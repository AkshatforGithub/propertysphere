import { z } from "zod";
import { audit, q, q1, tx, type Db } from "./db";
import { conflict, forbidden, unprocessable } from "./http";
import { leaseFor, managesProperty } from "./access";
import { charge, esign, payout, ProviderError } from "./sandbox";
import { insertSchedule, payKey, providerFailed, recordFailure } from "./rent";
import { notify } from "./notify";
import { listingEvent } from "./properties";
import type { User } from "./auth";

const LEASE_LIST = `SELECT l.*, t.name AS tenant_name, u.label, p.id AS property_id, p.name AS property_name, p.city,
  d.status AS deposit_status, d.amount_cents AS deposit_held,
  (SELECT COALESCE(sum(amount_cents), 0)::int FROM rent_schedule r WHERE r.lease_id = l.id AND r.status = 'overdue') AS overdue_cents,
  (SELECT row_to_json(n) FROM (SELECT id, due_date, amount_cents, status FROM rent_schedule r WHERE r.lease_id = l.id AND r.status <> 'paid' ORDER BY due_date LIMIT 1) n) AS next_due
  FROM leases l JOIN users t ON t.id = l.tenant_id JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id
  LEFT JOIN deposits d ON d.lease_id = l.id`;

export function listLeases(u: User) {
  if (u.role === "tenant") return q(`${LEASE_LIST} WHERE l.tenant_id = $1 ORDER BY l.start_date DESC`, [u.id]);
  return q(`${LEASE_LIST} WHERE ($1 = 'admin' OR p.owner_id = $2 OR p.broker_id = $2) ORDER BY l.status = 'active' DESC, l.start_date DESC`, [u.role, u.id]);
}

export async function getLease(u: User, id: string) {
  await leaseFor(u, id);
  const [lease, schedule, payments, occupants, documents] = await Promise.all([
    q1(`${LEASE_LIST} WHERE l.id = $1`, [id]),
    q("SELECT * FROM rent_schedule WHERE lease_id = $1 ORDER BY period_start", [id]),
    q("SELECT id, schedule_id, kind, amount_cents, status, provider_ref, error, created_at FROM payments WHERE lease_id = $1 ORDER BY created_at DESC", [id]),
    q("SELECT name, relation FROM lease_occupants WHERE lease_id = $1 ORDER BY relation DESC, name", [id]),
    q("SELECT id, name, kind, visibility, size, created_at FROM documents WHERE lease_id = $1 ORDER BY created_at", [id]),
  ]);
  const deposit = await q1("SELECT * FROM deposits WHERE lease_id = $1", [id]);
  return { ...lease, schedule, payments, occupants, documents, deposit };
}

export const signSchema = z.object({
  simulate: z.enum(["ok", "fail", "timeout"]).optional(),
  occupants: z.array(z.object({ name: z.string().trim().min(2).max(80), relation: z.string().trim().min(2).max(40) })).max(9).default([]),
  idempotency_key: z.string().optional(),
});

/**
 * The step that turns a reservation into a tenancy. In one transaction: sandbox e-signature, deposit charge
 * (new leases only; a renewal carries the held deposit over), lease → active, listing → let, rent schedule.
 * A declined or timed-out charge changes nothing. Replaying the same key returns the signed lease.
 */
export async function signLease(u: User, req: Request, id: string, raw: unknown) {
  const b = signSchema.parse(raw);
  const key = payKey(req, b);
  const prior = await q1<{ status: string; lease_id: string; kind: string }>("SELECT status, lease_id, kind FROM payments WHERE idempotency_key = $1", [key]);
  if (prior && (prior.lease_id !== id || prior.kind !== "deposit")) throw conflict("This idempotency key was used for another payment", "key_reused");
  const replayLease = await q1<{ status: string; signature_ref: string | null }>("SELECT status, signature_ref FROM leases WHERE id = $1", [id]);
  if (replayLease?.status === "active" && (prior?.status === "succeeded" || replayLease.signature_ref === `key:${key}`)) {
    await leaseFor(u, id);
    return { lease: await q1("SELECT * FROM leases WHERE id = $1", [id]), replay: true };
  }
  let depositCents = 0;
  try {
    return await tx(async (c) => {
      const l = await leaseFor(u, id, c, true);
      if (l.tenant_id !== u.id) throw forbidden("Only the tenant named on the lease can sign it");
      if (l.status !== "pending_signature") throw conflict(`This lease is ${l.status}`, "invalid_transition");
      const today = (await q1<{ d: string }>("SELECT current_date::text AS d", [], c))!.d;
      if (l.end_date <= today) throw conflict("This lease has already run out; ask for a new one", "lease_expired");

      const sig = await esign(l.id, u.id);
      const renewal = !!l.renewed_from;
      let paymentId: string | null = null;
      if (renewal) {
        await c.query("UPDATE deposits SET lease_id = $1 WHERE lease_id = $2 AND status = 'held'", [l.id, l.renewed_from]);
      } else {
        depositCents = l.deposit_cents;
        const res = await charge(l.deposit_cents, key, b.simulate);
        const p = await q1<{ id: string }>(
          `INSERT INTO payments (lease_id, kind, amount_cents, idempotency_key, status, provider_ref, payer_id) VALUES ($1,'deposit',$2,$3,'succeeded',$4,$5)
           ON CONFLICT (idempotency_key) DO UPDATE SET status = 'succeeded', provider_ref = EXCLUDED.provider_ref, error = NULL RETURNING id`,
          [l.id, l.deposit_cents, key, res.providerRef, u.id], c);
        paymentId = p!.id;
        await c.query("UPDATE deposits SET status = 'held' WHERE lease_id = $1", [l.id]);
      }
      const lease = await q1("UPDATE leases SET status = 'active', signature_ref = $2, signed_at = now() WHERE id = $1 RETURNING *", [l.id, sig.envelopeRef], c);
      await c.query("INSERT INTO lease_occupants (lease_id, name, relation) VALUES ($1, $2, 'tenant') ON CONFLICT DO NOTHING", [l.id, u.name]);
      for (const o of b.occupants)
        await c.query("INSERT INTO lease_occupants (lease_id, name, relation) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [l.id, o.name, o.relation]);
      await insertSchedule(c, l.id, l.start_date, l.end_date, l.rent_cents);

      if (!renewal) {
        const listing = await q1<{ id: string; status: string }>("SELECT id, status FROM listings WHERE unit_id = $1 AND status <> 'closed' FOR UPDATE", [l.unit_id], c);
        if (listing && listing.status !== "let") {
          await c.query("UPDATE listings SET status = 'let' WHERE id = $1", [listing.id]);
          await listingEvent(c, listing.id, listing.status, "let", u.id, `lease ${l.id} signed`);
        }
      }
      const text = `Residential lease ${l.id}\nUnit ${l.unit_id}, ${l.start_date} to ${l.end_date}\nRent ${(l.rent_cents / 100).toFixed(2)} per month, deposit ${(l.deposit_cents / 100).toFixed(2)}\n` +
        `Signed by ${u.name} via sandbox envelope ${sig.envelopeRef}.\n${sig.note}.`;
      await c.query(
        `INSERT INTO documents (property_id, lease_id, name, kind, visibility, mime, size, content, uploaded_by) VALUES ($1,$2,$3,'lease','parties','text/plain',$4,convert_to($5,'UTF8'),$6)`,
        [l.property_id, l.id, `Lease ${l.id}.txt`, Buffer.byteLength(text), text, u.id]);
      await audit(c, "lease", l.id, "signed", u.id, { envelope: sig.envelopeRef, binding: false, deposit_payment: paymentId, renewal });
      await notify(c, l.broker_id ?? l.owner_id, `Lease ${l.id} signed`, `${u.name} signed${renewal ? " the renewal" : " and paid the deposit"}. The tenancy is confirmed.`);
      return { lease, replay: false };
    });
  } catch (e) {
    if (e instanceof ProviderError) {
      await recordFailure({ lease_id: id, schedule_id: null, kind: "deposit", amount_cents: depositCents, key, payer: u.id, error: e.message });
      throw providerFailed(e);
    }
    throw e;
  }
}

/** Manager withdraws an unsigned lease: the reservation is released and the listing goes back on the market. */
export async function cancelPending(u: User, id: string, raw: unknown) {
  const { reason } = z.object({ reason: z.string().trim().min(3).max(300) }).parse(raw);
  return tx(async (c) => {
    const l = await leaseFor(u, id, c, true);
    if (!managesProperty(u, l)) throw forbidden("Only the property's managers can cancel a lease");
    if (l.status !== "pending_signature") throw conflict(`Only an unsigned lease can be cancelled; this one is ${l.status}`, "invalid_transition");
    await c.query("UPDATE leases SET status = 'cancelled', ended_at = now() WHERE id = $1", [id]);
    await c.query("DELETE FROM deposits WHERE lease_id = $1 AND status = 'pending'", [id]);
    if (!l.renewed_from) await relist(c, l.unit_id, u.id, `lease ${id} cancelled`);
    await audit(c, "lease", id, "cancelled", u.id, { reason });
    await notify(c, l.tenant_id, `Lease ${id} cancelled`, reason);
    return { id, status: "cancelled" };
  });
}

async function relist(c: Db, unitId: string, actor: string, note: string) {
  const busy = await q1("SELECT 1 FROM leases WHERE unit_id = $1 AND status IN ('active','pending_signature') AND current_date < end_date", [unitId], c);
  const listing = await q1<{ id: string; status: string }>("SELECT id, status FROM listings WHERE unit_id = $1 AND status <> 'closed' FOR UPDATE", [unitId], c);
  if (!busy && listing && ["reserved", "let"].includes(listing.status)) {
    await c.query("UPDATE listings SET status = 'live', available_from = current_date WHERE id = $1", [listing.id]);
    await listingEvent(c, listing.id, listing.status, "live", actor, note);
  }
}

export const renewSchema = z.object({
  months: z.number().int().min(6).max(24),
  rent_cents: z.number().int().positive().optional(),
});

/** Offer a renewal: a new pending lease that starts the day the current one ends. Rent may rise at most 10%. */
export async function renewLease(u: User, id: string, raw: unknown) {
  const b = renewSchema.parse(raw);
  return tx(async (c) => {
    const l = await leaseFor(u, id, c, true);
    if (!managesProperty(u, l)) throw forbidden("Only the property's managers can offer a renewal");
    if (l.status !== "active") throw conflict("Only an active lease can be renewed", "invalid_transition");
    const existing = await q1("SELECT id FROM leases WHERE renewed_from = $1 AND status IN ('pending_signature','active')", [l.id], c);
    if (existing) throw conflict("A renewal already exists for this lease", "renewal_exists");
    const rent = b.rent_cents ?? l.rent_cents;
    if (rent > Math.round(l.rent_cents * 1.1)) throw unprocessable("A renewal may raise rent by at most 10%", "rent_increase_too_high", { max: Math.round(l.rent_cents * 1.1) });
    const lease = await q1<{ id: string }>(
      `INSERT INTO leases (unit_id, tenant_id, start_date, end_date, rent_cents, deposit_cents, status, renewed_from)
       VALUES ($1,$2,$3::date,($3::date + make_interval(months => $4))::date,$5,$6,'pending_signature',$7) RETURNING *`,
      [l.unit_id, l.tenant_id, l.end_date, b.months, rent, l.deposit_cents, l.id], c);
    await audit(c, "lease", lease!.id, "renewal_offered", u.id, { renewed_from: l.id, rent_cents: rent });
    await notify(c, l.tenant_id, "Renewal offer", `A ${b.months}-month renewal from ${l.end_date} is ready to sign (lease ${lease!.id}).`);
    return lease;
  });
}

/** End an active lease early or on its end date. Unbilled future periods are dropped; the deposit waits for settlement. */
export async function endLease(u: User, id: string, raw: unknown) {
  const b = z.object({ end_date: z.iso.date().optional(), reason: z.string().trim().max(300).optional() }).parse(raw);
  return tx(async (c) => {
    const l = await leaseFor(u, id, c, true);
    if (!managesProperty(u, l)) throw forbidden("Only the property's managers can end a lease");
    if (l.status !== "active") throw conflict(`This lease is ${l.status}`, "invalid_transition");
    const today = (await q1<{ d: string }>("SELECT current_date::text AS d", [], c))!.d;
    const end = b.end_date ?? today;
    if (end <= l.start_date || end > l.end_date) throw unprocessable(`End date must fall after ${l.start_date} and on or before ${l.end_date}`, "bad_end_date");
    await c.query("UPDATE leases SET status = 'ended', end_date = $2, ended_at = now() WHERE id = $1", [id, end]);
    const dropped = await q("DELETE FROM rent_schedule WHERE lease_id = $1 AND period_start >= $2 AND status <> 'paid' RETURNING id", [id, end], c);
    const renewal = await q1<{ id: string }>("SELECT id FROM leases WHERE renewed_from = $1 AND status = 'pending_signature'", [id], c);
    if (renewal) await c.query("UPDATE leases SET status = 'cancelled', ended_at = now() WHERE id = $1", [renewal.id]);
    await relist(c, l.unit_id, u.id, `lease ${id} ended`);
    await audit(c, "lease", id, "ended", u.id, { end_date: end, dropped_periods: dropped.length, reason: b.reason ?? null });
    await notify(c, l.tenant_id, `Lease ${id} ended`, `Your lease ends on ${end}. Your deposit will be settled after the move-out check.`);
    return { id, status: "ended", end_date: end, dropped_periods: dropped.length };
  });
}

export const refundSchema = z.object({
  deductions: z.array(z.object({ reason: z.string().trim().min(3).max(120), amount_cents: z.number().int().positive() })).max(10).default([]),
  simulate: z.enum(["ok", "fail", "timeout"]).optional(),
});

/** Settle the deposit of an ended lease: itemised deductions (never more than held), the rest paid back once. */
export async function settleDeposit(u: User, id: string, raw: unknown) {
  const b = refundSchema.parse(raw);
  try {
    return await tx(async (c) => {
      const l = await leaseFor(u, id, c, true);
      if (!managesProperty(u, l)) throw forbidden("Only the property's managers settle deposits");
      if (l.status !== "ended") throw conflict("The deposit is settled after the lease ends", "lease_not_ended");
      const d = await q1<{ id: number; amount_cents: number; status: string }>("SELECT * FROM deposits WHERE lease_id = $1 FOR UPDATE", [id], c);
      if (!d) throw conflict("No deposit is held for this lease", "no_deposit");
      if (d.status !== "held") throw conflict(`The deposit is already ${d.status}`, "already_settled");
      const deducted = b.deductions.reduce((s, x) => s + x.amount_cents, 0);
      if (deducted > d.amount_cents) throw unprocessable("Deductions exceed the deposit held", "deductions_exceed_deposit", { held: d.amount_cents, deducted });
      const refund = d.amount_cents - deducted;
      const status = refund === 0 ? "forfeited" : deducted === 0 ? "refunded" : "partially_refunded";
      let ref: string | null = null;
      if (refund > 0) ref = (await payout(refund, `refund-${id}`, b.simulate)).providerRef;
      await c.query("UPDATE deposits SET status = $2, deductions = $3, refund_cents = $4, settled_at = now() WHERE id = $1", [d.id, status, JSON.stringify(b.deductions), refund]);
      if (refund > 0)
        await c.query(`INSERT INTO payments (lease_id, kind, amount_cents, idempotency_key, status, provider_ref, payer_id) VALUES ($1,'refund',$2,$3,'succeeded',$4,$5)`,
          [id, refund, `refund-${id}`, ref, u.id]);
      await audit(c, "deposit", String(d.id), status, u.id, { lease_id: id, deducted, refund });
      await notify(c, l.tenant_id, "Deposit settled", `Refund ${(refund / 100).toFixed(2)}; deductions ${(deducted / 100).toFixed(2)}.`);
      return { lease_id: id, status, held: d.amount_cents, deducted, refund_cents: refund };
    });
  } catch (e) {
    if (e instanceof ProviderError) throw providerFailed(e);
    throw e;
  }
}
