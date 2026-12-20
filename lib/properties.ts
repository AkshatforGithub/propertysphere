import { z } from "zod";
import { audit, q, q1, tx, type Db } from "./db";
import { conflict, forbidden, notFound } from "./http";
import { managesProperty, propertyFor, unitProperty } from "./access";
import { mapLink } from "./sandbox";
import type { User } from "./auth";

const UNIT_SQL = `SELECT u.*, l.id AS listing_id, l.status AS listing_status, l.title AS listing_title,
  (SELECT row_to_json(x) FROM (SELECT le.id, le.tenant_id, t.name AS tenant_name, le.start_date, le.end_date, le.status
     FROM leases le JOIN users t ON t.id = le.tenant_id
     WHERE le.unit_id = u.id AND le.status IN ('active', 'pending_signature') ORDER BY le.start_date LIMIT 1) x) AS lease
  FROM units u LEFT JOIN listings l ON l.unit_id = u.id AND l.status <> 'closed'`;

/** Properties the caller manages (owner: own, broker: assigned, admin: all), with unit counts. */
export function listProperties(u: User) {
  return q(
    `SELECT p.*, o.name AS owner_name, b.name AS broker_name,
            (SELECT count(*)::int FROM units WHERE property_id = p.id) AS units,
            (SELECT count(*)::int FROM units un JOIN leases l ON l.unit_id = un.id
              WHERE un.property_id = p.id AND l.status = 'active' AND current_date >= l.start_date AND current_date < l.end_date) AS occupied
     FROM properties p JOIN users o ON o.id = p.owner_id LEFT JOIN users b ON b.id = p.broker_id
     WHERE $1 = 'admin' OR p.owner_id = $2 OR p.broker_id = $2 ORDER BY p.id`, [u.role, u.id]);
}

export async function getProperty(u: User, id: string) {
  const p = await propertyFor(u, id);
  const [row, units] = await Promise.all([
    q1("SELECT p.*, o.name AS owner_name, b.name AS broker_name FROM properties p JOIN users o ON o.id = p.owner_id LEFT JOIN users b ON b.id = p.broker_id WHERE p.id = $1", [p.id]),
    q(`${UNIT_SQL} WHERE u.property_id = $1 ORDER BY u.label`, [p.id]),
  ]);
  return { ...row, units };
}

export const propertySchema = z.object({
  name: z.string().trim().min(2).max(80),
  address: z.string().trim().min(3).max(120),
  city: z.string().trim().min(2).max(60),
  kind: z.enum(["apartment", "house", "studio"]),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  purchase_price_cents: z.number().int().positive(),
  broker_id: z.string().optional(),
  owner_id: z.string().optional(),
});

export async function createProperty(u: User, raw: unknown) {
  if (u.role !== "owner" && u.role !== "admin") throw forbidden("Only owners add properties");
  const b = propertySchema.parse(raw);
  const ownerId = u.role === "owner" ? u.id : b.owner_id;
  if (!ownerId) throw conflict("owner_id is required", "owner_required");
  return tx(async (c) => {
    const [{ n }] = await q<{ n: number }>("SELECT count(*)::int + 1 AS n FROM properties", [], c);
    const id = `P-${n}-${crypto.randomUUID().slice(0, 4)}`;
    const p = await q1(
      `INSERT INTO properties (id, owner_id, broker_id, name, address, city, kind, lat, lng, purchase_price_cents)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [id, ownerId, b.broker_id ?? null, b.name, b.address, b.city, b.kind, b.lat, b.lng, b.purchase_price_cents], c);
    await audit(c, "property", id, "created", u.id, { name: b.name });
    return p;
  });
}

export const unitSchema = z.object({
  label: z.string().trim().min(1).max(40),
  beds: z.number().int().min(0).max(10),
  baths: z.number().int().min(1).max(10),
  sqft: z.number().int().positive().max(20000),
  rent_cents: z.number().int().positive(),
  deposit_cents: z.number().int().min(0),
}).refine((x) => x.deposit_cents <= x.rent_cents * 3, { message: "Deposit may be at most three months' rent", path: ["deposit_cents"] });

export async function createUnit(u: User, propertyId: string, raw: unknown) {
  const p = await propertyFor(u, propertyId);
  const b = unitSchema.parse(raw);
  return tx(async (c) => {
    const id = `U-${crypto.randomUUID().slice(0, 6)}`;
    const unit = await q1(
      "INSERT INTO units (id, property_id, label, beds, baths, sqft, rent_cents, deposit_cents) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
      [id, p.id, b.label, b.beds, b.baths, b.sqft, b.rent_cents, b.deposit_cents], c);
    await audit(c, "unit", id, "created", u.id, { property_id: p.id });
    return unit;
  });
}

// ---- listings ----

const LISTING_SQL = `SELECT l.*, u.label, u.beds, u.baths, u.sqft, u.rent_cents, u.deposit_cents,
  p.id AS property_id, p.name AS property_name, p.address, p.city, p.kind, p.lat, p.lng, p.owner_id, p.broker_id,
  b.name AS broker_name
  FROM listings l JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id LEFT JOIN users b ON b.id = p.broker_id`;

type ListingRow = { id: string; status: string; owner_id: string; broker_id: string | null; unit_id: string; lat: number; lng: number; property_id: string };

export async function getListing(u: User | null, id: string) {
  const l = await q1<ListingRow>(`${LISTING_SQL} WHERE l.id = $1`, [id]);
  if (!l) throw notFound("Listing");
  const manager = !!u && managesProperty(u, l);
  if (!manager && !["live", "reserved"].includes(l.status)) throw notFound("Listing");
  const history = manager ? await q("SELECT from_status, to_status, note, at FROM listing_events WHERE listing_id = $1 ORDER BY at, id", [id]) : [];
  const mine = u && !manager ? await myActivity(u.id, l.id, l.unit_id) : null;
  const { owner_id: _o, broker_id: _b, ...pub } = l;
  void _o; void _b;
  return { ...pub, map_url: mapLink(l.lat, l.lng), can_manage: manager, history, mine };
}

/** What the signed-in prospect has already done on this listing, so the page shows the right next step. */
async function myActivity(userId: string, listingId: string, unitId: string) {
  const [inquiries, visits, application] = await Promise.all([
    q("SELECT id, message, reply, status, created_at FROM inquiries WHERE listing_id = $1 AND user_id = $2 ORDER BY created_at DESC", [listingId, userId]),
    q("SELECT id, slot, status FROM visits WHERE listing_id = $1 AND user_id = $2 ORDER BY slot DESC", [listingId, userId]),
    q1("SELECT id, status, move_in, months FROM applications WHERE unit_id = $1 AND applicant_id = $2 ORDER BY created_at DESC LIMIT 1", [unitId, userId]),
  ]);
  return { inquiries, visits, application };
}

export const listingSchema = z.object({
  unit_id: z.string().min(1),
  title: z.string().trim().min(4).max(100),
  description: z.string().trim().max(2000).default(""),
  available_from: z.iso.date().optional(),
});

export async function createListing(u: User, raw: unknown) {
  const b = listingSchema.parse(raw);
  const p = await unitProperty(b.unit_id);
  if (!managesProperty(u, p)) throw forbidden("You do not manage this unit");
  return tx(async (c) => {
    const l = await q1<{ id: string }>(
      "INSERT INTO listings (unit_id, title, description, status, available_from) VALUES ($1,$2,$3,'draft',COALESCE($4::date, current_date)) RETURNING *",
      [b.unit_id, b.title, b.description, b.available_from ?? null], c);
    await listingEvent(c, l!.id, null, "draft", u.id, "created");
    return l;
  });
}

/** Statuses a person may set. `reserved` and `let` only come from the lease workflow. */
const MANUAL: Record<string, string[]> = {
  draft: ["live", "closed"],
  live: ["paused", "closed"],
  paused: ["live", "closed"],
};

export async function setListingStatus(u: User, id: string, raw: unknown) {
  const { status, note } = z.object({ status: z.enum(["live", "paused", "closed"]), note: z.string().max(200).optional() }).parse(raw);
  return tx(async (c) => {
    const l = await q1<ListingRow>(`${LISTING_SQL} WHERE l.id = $1 FOR UPDATE OF l`, [id], c);
    if (!l) throw notFound("Listing");
    if (!managesProperty(u, l)) throw forbidden("You do not manage this listing");
    if (!MANUAL[l.status]?.includes(status))
      throw conflict(`A ${l.status} listing cannot be set to ${status}`, "invalid_transition");
    if (status === "live") {
      const busy = await q1(
        "SELECT id FROM leases WHERE unit_id = $1 AND status IN ('active','pending_signature') AND current_date < end_date", [l.unit_id], c);
      if (busy) throw conflict("The unit has a live lease; it cannot be advertised as available", "unit_not_available");
    }
    await c.query("UPDATE listings SET status = $2 WHERE id = $1", [id, status]);
    await listingEvent(c, id, l.status, status, u.id, note ?? null);
    return { id, status };
  });
}

export async function listingEvent(db: Db, listingId: string, from: string | null, to: string, actor: string | null, note: string | null) {
  await db.query("INSERT INTO listing_events (listing_id, from_status, to_status, actor, note) VALUES ($1,$2,$3,$4,$5)", [listingId, from, to, actor, note]);
  await audit(db, "listing", listingId, `status:${to}`, actor, { from, note });
}
