import { z } from "zod";
import { audit, pool, q, q1, tx, type Db } from "./db";
import { ApiError, conflict, forbidden, notFound, unprocessable } from "./http";
import { leaseFor } from "./access";
import { charge, ProviderError, type Simulate } from "./sandbox";
import { notify } from "./notify";
import type { User } from "./auth";

/**
 * Rent schedule: rent is due on the 1st. A lease that starts mid-month pays a pro-rated first period
 * (days in the period / days in that month, rounded to the cent); a lease that ends mid-month pays a
 * pro-rated last period. All amounts are integer cents.
 */
export type Period = { period_start: string; period_end: string; due_date: string; amount_cents: number };

const parse = (d: string) => { const [y, m, dd] = d.split("-").map(Number); return Date.UTC(y, m - 1, dd); };
const fmt = (t: number) => new Date(t).toISOString().slice(0, 10);
const DAY = 86400_000;
const firstOfNext = (t: number) => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); };
const daysInMonth = (t: number) => { const d = new Date(t); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); };

export function buildSchedule(start: string, end: string, rentCents: number): Period[] {
  if (!Number.isInteger(rentCents) || rentCents <= 0) throw new Error("rent must be a positive whole number of cents");
  const s = parse(start), e = parse(end);
  if (!(e > s)) throw new Error("end must be after start");
  const out: Period[] = [];
  for (let cur = s; cur < e; ) {
    const next = Math.min(firstOfNext(cur), e);
    const days = Math.round((next - cur) / DAY);
    const full = days === daysInMonth(cur);
    out.push({ period_start: fmt(cur), period_end: fmt(next), due_date: fmt(cur), amount_cents: full ? rentCents : Math.round((rentCents * days) / daysInMonth(cur)) });
    cur = next;
  }
  return out;
}

export async function insertSchedule(db: Db, leaseId: string, start: string, end: string, rentCents: number) {
  for (const p of buildSchedule(start, end, rentCents))
    await db.query("INSERT INTO rent_schedule (lease_id, period_start, period_end, due_date, amount_cents) VALUES ($1,$2,$3,$4,$5)",
      [leaseId, p.period_start, p.period_end, p.due_date, p.amount_cents]);
}

/** One statement flips every unpaid period past its due date to overdue and queues a reminder for each tenant. */
export async function markOverdue(db: Db = pool) {
  const rows = await q<{ id: number }>(
    `WITH flipped AS (
       UPDATE rent_schedule SET status = 'overdue' WHERE status = 'due' AND due_date < current_date RETURNING id, lease_id, due_date, amount_cents
     ), sent AS (
       INSERT INTO notifications (user_id, subject, body)
       SELECT l.tenant_id, 'Rent overdue', 'Rent of $' || to_char(f.amount_cents / 100.0, 'FM999,990.00') || ' due ' || f.due_date || ' is overdue.'
       FROM flipped f JOIN leases l ON l.id = f.lease_id RETURNING 1
     ) SELECT id FROM flipped`, [], db);
  return { marked_overdue: rows.length };
}

export const payKey = (req: Request, b: { idempotency_key?: string }) => {
  const key = req.headers.get("idempotency-key") ?? b.idempotency_key;
  if (!key || key.length < 8 || key.length > 100) throw new ApiError(400, "idempotency_key_required", "Send an Idempotency-Key (8-100 chars)");
  return key;
};

type Payment = { id: string; schedule_id: number | null; status: string; lease_id: string; kind: string; amount_cents: number };

/** Stores a failed provider attempt outside the rolled-back transaction, so it shows in history and reports. */
export async function recordFailure(p: { lease_id: string; schedule_id: number | null; kind: string; amount_cents: number; key: string; payer: string; error: string }) {
  await pool.query(
    `INSERT INTO payments (lease_id, schedule_id, kind, amount_cents, idempotency_key, status, error, payer_id) VALUES ($1,$2,$3,$4,$5,'failed',$6,$7)
     ON CONFLICT (idempotency_key) DO UPDATE SET error = EXCLUDED.error, created_at = now()`,
    [p.lease_id, p.schedule_id, p.kind, p.amount_cents, p.key, p.error, p.payer]);
}

export const providerFailed = (e: ProviderError) =>
  new ApiError(e.kind === "timeout" ? 504 : 402, e.kind === "timeout" ? "payment_timeout" : "payment_declined",
    e.kind === "timeout" ? "The payment provider did not answer in time. Nothing was charged; try again." : e.message);

export const paySchema = z.object({
  schedule_id: z.number().int().positive(),
  amount_cents: z.number().int().positive(),
  simulate: z.enum(["ok", "fail", "timeout"]).optional(),
  idempotency_key: z.string().optional(),
});

/**
 * Pay one rent period. The period row is locked, so two concurrent payments serialise; the amount must
 * match the schedule exactly; the same idempotency key replays the stored result instead of charging twice.
 */
export async function payRent(u: User, req: Request, raw: unknown) {
  const b = paySchema.parse(raw);
  const key = payKey(req, b);
  const prior = await q1<Payment>("SELECT * FROM payments WHERE idempotency_key = $1", [key]);
  if (prior && (Number(prior.schedule_id) !== b.schedule_id || prior.kind !== "rent")) throw conflict("This idempotency key was used for another payment", "key_reused");
  if (prior?.status === "succeeded") return { payment: prior, replay: true };

  const period = await q1<{ lease_id: string; amount_cents: number }>("SELECT lease_id, amount_cents FROM rent_schedule WHERE id = $1", [b.schedule_id]);
  if (!period) throw notFound("Rent period");
  try {
    return await tx(async (c) => {
      const lease = await leaseFor(u, period.lease_id, c);
      if (lease.tenant_id !== u.id) throw forbidden("Only the tenant on the lease pays rent");
      if (lease.status !== "active") throw conflict("Rent can only be paid on an active lease", "lease_not_active");
      const row = (await q1<{ status: string; amount_cents: number; due_date: string }>("SELECT * FROM rent_schedule WHERE id = $1 FOR UPDATE", [b.schedule_id], c))!;
      if (row.status === "paid") throw conflict("This rent period is already paid", "already_paid");
      if (b.amount_cents !== row.amount_cents)
        throw unprocessable(`Amount must be exactly ${row.amount_cents} cents for this period`, "amount_mismatch", { expected: row.amount_cents, got: b.amount_cents });
      const res = await charge(row.amount_cents, key, b.simulate);
      const payment = await q1<Payment>(
        `INSERT INTO payments (lease_id, schedule_id, kind, amount_cents, idempotency_key, status, provider_ref, payer_id)
         VALUES ($1,$2,'rent',$3,$4,'succeeded',$5,$6)
         ON CONFLICT (idempotency_key) DO UPDATE SET status = 'succeeded', provider_ref = EXCLUDED.provider_ref, error = NULL, created_at = now()
         RETURNING *`, [lease.id, b.schedule_id, row.amount_cents, key, res.providerRef, u.id], c);
      await c.query("UPDATE rent_schedule SET status = 'paid', paid_at = now() WHERE id = $1", [b.schedule_id]);
      await audit(c, "rent", String(b.schedule_id), "paid", u.id, { payment_id: payment!.id, amount_cents: row.amount_cents });
      await notify(c, lease.broker_id ?? lease.owner_id, "Rent received", `${u.name} paid ${row.amount_cents / 100} for ${row.due_date}.`);
      return { payment, replay: false };
    });
  } catch (e) {
    if (e instanceof ProviderError) {
      await recordFailure({ lease_id: period.lease_id, schedule_id: b.schedule_id, kind: "rent", amount_cents: b.amount_cents, key, payer: u.id, error: e.message });
      throw providerFailed(e);
    }
    throw e;
  }
}
