import { z } from "zod";
import { audit, q, q1, tx, type Db } from "./db";
import { conflict, forbidden, notFound, unprocessable } from "./http";
import { managesProperty, type PropertyRow } from "./access";
import { notify } from "./notify";
import { listingEvent } from "./properties";
import type { User } from "./auth";

/**
 * Rental lifecycle, part one: inquiry → viewing → application → decision.
 * Approval creates a lease in `pending_signature`. That is a reservation, not a tenancy:
 * the tenant only becomes active once the lease is signed and the deposit is paid (see leases.ts).
 */

type ListingCtx = PropertyRow & { listing_id: string; listing_status: string; unit_id: string; title: string; available_from: string; rent_cents: number };

async function listingCtx(listingId: string, db: Db, lock = false) {
  const l = await q1<ListingCtx>(
    `SELECT l.id AS listing_id, l.status AS listing_status, l.unit_id, l.title, l.available_from, u.rent_cents,
            p.id, p.owner_id, p.broker_id, p.name, p.city
     FROM listings l JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id WHERE l.id = $1 ${lock ? "FOR UPDATE OF l" : ""}`,
    [listingId], db);
  if (!l) throw notFound("Listing");
  return l;
}
const contactFor = (p: PropertyRow) => p.broker_id ?? p.owner_id;

// ---- inquiries ----

export async function createInquiry(u: User, raw: unknown) {
  if (u.role !== "tenant") throw forbidden("Only tenants send inquiries");
  const b = z.object({ listing_id: z.string(), message: z.string().trim().min(5).max(1000) }).parse(raw);
  return tx(async (c) => {
    const l = await listingCtx(b.listing_id, c);
    if (!["live", "reserved"].includes(l.listing_status)) throw conflict("This listing is not taking inquiries", "listing_closed");
    const row = await q1<{ id: string }>("INSERT INTO inquiries (listing_id, user_id, message) VALUES ($1,$2,$3) RETURNING *", [l.listing_id, u.id, b.message], c);
    await notify(c, contactFor(l), `New question on ${l.title}`, `${u.name}: ${b.message}`);
    return row;
  });
}

export async function replyInquiry(u: User, id: string, raw: unknown) {
  const { reply } = z.object({ reply: z.string().trim().min(2).max(1000) }).parse(raw);
  return tx(async (c) => {
    const i = await q1<{ listing_id: string; user_id: string; status: string }>("SELECT * FROM inquiries WHERE id = $1 FOR UPDATE", [id], c);
    if (!i) throw notFound("Inquiry");
    const l = await listingCtx(i.listing_id, c);
    if (!managesProperty(u, l)) throw forbidden("You do not manage this listing");
    if (i.status === "closed") throw conflict("This inquiry is closed", "invalid_transition");
    const row = await q1("UPDATE inquiries SET reply = $2, status = 'answered' WHERE id = $1 RETURNING *", [id, reply], c);
    await notify(c, i.user_id, `Reply about ${l.title}`, reply);
    return row;
  });
}

// ---- viewings ----

export const visitSchema = z.object({
  listing_id: z.string(),
  slot: z.iso.datetime({ offset: true }),
});

export async function bookVisit(u: User, raw: unknown) {
  if (u.role !== "tenant") throw forbidden("Only tenants book viewings");
  const b = visitSchema.parse(raw);
  const slot = new Date(b.slot);
  const now = Date.now();
  if (slot.getTime() <= now) throw unprocessable("Pick a time in the future", "slot_in_past");
  if (slot.getTime() > now + 60 * 86400_000) throw unprocessable("Viewings can be booked up to 60 days ahead", "slot_too_far");
  if (slot.getUTCMinutes() % 30 !== 0 || slot.getUTCSeconds() !== 0) throw unprocessable("Viewings start on the hour or half hour", "slot_not_aligned");
  return tx(async (c) => {
    const l = await listingCtx(b.listing_id, c);
    if (l.listing_status !== "live") throw conflict("This listing is not open for viewings", "listing_closed");
    const row = await q1("INSERT INTO visits (listing_id, user_id, slot) VALUES ($1,$2,$3) RETURNING *", [l.listing_id, u.id, slot.toISOString()], c);
    await notify(c, contactFor(l), `Viewing request: ${l.title}`, `${u.name} asked for ${slot.toUTCString()}`);
    return row;
  });
}

const VISIT_NEXT: Record<string, string[]> = { requested: ["confirmed", "cancelled"], confirmed: ["done", "cancelled"] };

export async function setVisitStatus(u: User, id: string, raw: unknown) {
  const { status } = z.object({ status: z.enum(["confirmed", "done", "cancelled"]) }).parse(raw);
  return tx(async (c) => {
    const v = await q1<{ listing_id: string; user_id: string; status: string }>("SELECT * FROM visits WHERE id = $1 FOR UPDATE", [id], c);
    if (!v) throw notFound("Visit");
    const l = await listingCtx(v.listing_id, c);
    const manager = managesProperty(u, l);
    const visitor = u.id === v.user_id;
    if (!manager && !(visitor && status === "cancelled")) throw forbidden("You cannot change this viewing");
    if (!VISIT_NEXT[v.status]?.includes(status)) throw conflict(`A ${v.status} viewing cannot become ${status}`, "invalid_transition");
    const row = await q1("UPDATE visits SET status = $2 WHERE id = $1 RETURNING *", [id, status], c);
    await notify(c, manager ? v.user_id : contactFor(l), `Viewing ${status}: ${l.title}`, `The viewing is now ${status}.`);
    return row;
  });
}

// ---- applications ----

export const applicationSchema = z.object({
  listing_id: z.string(),
  move_in: z.iso.date(),
  months: z.number().int().min(6).max(24),
  household: z.number().int().min(1).max(10),
  monthly_income_cents: z.number().int().min(0),
  note: z.string().trim().max(1000).default(""),
});

export async function apply(u: User, raw: unknown) {
  if (u.role !== "tenant") throw forbidden("Only tenants apply");
  const b = applicationSchema.parse(raw);
  return tx(async (c) => {
    const l = await listingCtx(b.listing_id, c);
    if (l.listing_status !== "live") throw conflict("This listing is not taking applications", "listing_closed");
    const today = (await q1<{ d: string }>("SELECT current_date::text AS d", [], c))!.d;
    if (b.move_in < today) throw unprocessable("Move-in date is in the past", "move_in_past");
    if (b.move_in < l.available_from) throw unprocessable(`The unit is available from ${l.available_from}`, "move_in_too_early");
    const row = await q1<{ id: string }>(
      `INSERT INTO applications (listing_id, unit_id, applicant_id, move_in, months, household, monthly_income_cents, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [l.listing_id, l.unit_id, u.id, b.move_in, b.months, b.household, b.monthly_income_cents, b.note], c);
    await audit(c, "application", row!.id, "submitted", u.id, { unit_id: l.unit_id });
    await notify(c, contactFor(l), `New application: ${l.title}`, `${u.name} applied for a ${b.months}-month lease from ${b.move_in}.`);
    return row;
  });
}

export async function withdraw(u: User, id: string) {
  return tx(async (c) => {
    const a = await q1<{ applicant_id: string; status: string }>("SELECT * FROM applications WHERE id = $1 FOR UPDATE", [id], c);
    if (!a) throw notFound("Application");
    if (a.applicant_id !== u.id) throw forbidden("This application is not yours");
    if (a.status !== "submitted") throw conflict(`A ${a.status} application cannot be withdrawn`, "invalid_transition");
    await audit(c, "application", id, "withdrawn", u.id);
    return q1("UPDATE applications SET status = 'withdrawn', decided_at = now() WHERE id = $1 RETURNING *", [id], c);
  });
}

type AppRow = { id: string; listing_id: string; unit_id: string; applicant_id: string; move_in: string; months: number; status: string };

/**
 * Approve or reject. Approval runs in one transaction with the unit row locked, so two approvals for the
 * same unit serialise: the first creates the pending lease, the second hits the overlap constraint (409).
 * Competing open applications with overlapping dates are rejected in the same transaction.
 */
export async function decide(u: User, id: string, raw: unknown) {
  const b = z.object({ decision: z.enum(["approve", "reject"]), reason: z.string().trim().max(500).optional() }).parse(raw);
  return tx(async (c) => {
    const a = await q1<AppRow>("SELECT * FROM applications WHERE id = $1 FOR UPDATE", [id], c);
    if (!a) throw notFound("Application");
    const l = await listingCtx(a.listing_id, c, true);
    if (!managesProperty(u, l)) throw forbidden("You do not manage this unit");
    if (a.status !== "submitted") throw conflict(`This application is already ${a.status}`, "invalid_transition");

    if (b.decision === "reject") {
      if (!b.reason || b.reason.length < 3) throw unprocessable("Give the applicant a reason", "reason_required");
      await c.query("UPDATE applications SET status = 'rejected', decided_by = $2, decided_at = now(), reason = $3 WHERE id = $1", [id, u.id, b.reason]);
      await audit(c, "application", id, "rejected", u.id, { reason: b.reason });
      await notify(c, a.applicant_id, `Application update: ${l.title}`, `Your application was not accepted. ${b.reason}`);
      return { application: { ...a, status: "rejected" }, lease: null };
    }

    await c.query("SELECT id FROM units WHERE id = $1 FOR UPDATE", [a.unit_id]);
    const unit = (await q1<{ rent_cents: number; deposit_cents: number }>("SELECT rent_cents, deposit_cents FROM units WHERE id = $1", [a.unit_id], c))!;
    const lease = await q1<{ id: string; start_date: string; end_date: string }>(
      `INSERT INTO leases (unit_id, application_id, tenant_id, start_date, end_date, rent_cents, deposit_cents, status)
       VALUES ($1, $2, $3, $4::date, ($4::date + make_interval(months => $5))::date, $6, $7, 'pending_signature') RETURNING *`,
      [a.unit_id, a.id, a.applicant_id, a.move_in, a.months, unit.rent_cents, unit.deposit_cents], c);
    await c.query("INSERT INTO deposits (lease_id, amount_cents, status) VALUES ($1, $2, 'pending')", [lease!.id, unit.deposit_cents]);
    await c.query("UPDATE applications SET status = 'approved', decided_by = $2, decided_at = now(), reason = $3 WHERE id = $1", [id, u.id, b.reason ?? null]);

    const losers = await q<{ id: string; applicant_id: string }>(
      `UPDATE applications SET status = 'rejected', decided_by = $2, decided_at = now(), reason = 'The unit was reserved for another applicant'
       WHERE unit_id = $1 AND status = 'submitted' AND id <> $3
         AND daterange(move_in, (move_in + make_interval(months => months))::date) && daterange($4::date, $5::date)
       RETURNING id, applicant_id`, [a.unit_id, u.id, a.id, lease!.start_date, lease!.end_date], c);
    for (const x of losers) await notify(c, x.applicant_id, `Application update: ${l.title}`, "The unit was reserved for another applicant.");

    if (["live", "paused"].includes(l.listing_status)) {
      await c.query("UPDATE listings SET status = 'reserved' WHERE id = $1", [l.listing_id]);
      await listingEvent(c, l.listing_id, l.listing_status, "reserved", u.id, `held for ${a.id} until the lease is signed`);
    }
    await audit(c, "application", id, "approved", u.id, { lease_id: lease!.id, auto_rejected: losers.map((x) => x.id) });
    await audit(c, "lease", lease!.id, "created", u.id, { status: "pending_signature", application_id: id });
    await notify(c, a.applicant_id, `Approved: ${l.title}`, `Your application was approved. Sign lease ${lease!.id} and pay the deposit to confirm the tenancy.`);
    return { application: { ...a, status: "approved" }, lease, auto_rejected: losers.map((x) => x.id) };
  });
}

// ---- lists for the portals ----

const MANAGED = "($1 = 'admin' OR p.owner_id = $2 OR p.broker_id = $2)";

export function listInquiries(u: User) {
  return u.role === "tenant"
    ? q(`SELECT i.*, l.title FROM inquiries i JOIN listings l ON l.id = i.listing_id WHERE i.user_id = $1 ORDER BY i.created_at DESC`, [u.id])
    : q(`SELECT i.*, l.title, us.name AS user_name FROM inquiries i JOIN listings l ON l.id = i.listing_id JOIN units un ON un.id = l.unit_id
         JOIN properties p ON p.id = un.property_id JOIN users us ON us.id = i.user_id WHERE ${MANAGED} ORDER BY i.status = 'open' DESC, i.created_at DESC`, [u.role, u.id]);
}

export function listVisits(u: User) {
  return u.role === "tenant"
    ? q(`SELECT v.*, l.title FROM visits v JOIN listings l ON l.id = v.listing_id WHERE v.user_id = $1 ORDER BY v.slot DESC`, [u.id])
    : q(`SELECT v.*, l.title, us.name AS user_name FROM visits v JOIN listings l ON l.id = v.listing_id JOIN units un ON un.id = l.unit_id
         JOIN properties p ON p.id = un.property_id JOIN users us ON us.id = v.user_id WHERE ${MANAGED} ORDER BY v.slot`, [u.role, u.id]);
}

const APP_COLS = `a.*, l.title, un.label, un.rent_cents, p.name AS property_name, us.name AS applicant_name,
  round(a.monthly_income_cents::numeric / un.rent_cents, 1)::float8 AS income_to_rent,
  le.id AS lease_id, le.status AS lease_status`;
const APP_FROM = `FROM applications a JOIN listings l ON l.id = a.listing_id JOIN units un ON un.id = a.unit_id JOIN properties p ON p.id = un.property_id
  JOIN users us ON us.id = a.applicant_id LEFT JOIN leases le ON le.application_id = a.id`;

export function listApplications(u: User) {
  return u.role === "tenant"
    ? q(`SELECT ${APP_COLS} ${APP_FROM} WHERE a.applicant_id = $1 ORDER BY a.created_at DESC`, [u.id])
    : q(`SELECT ${APP_COLS} ${APP_FROM} WHERE ${MANAGED} ORDER BY a.status = 'submitted' DESC, a.created_at DESC`, [u.role, u.id]);
}
