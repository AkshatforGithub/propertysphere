import { q1, type Db, pool } from "./db";
import { forbidden, notFound } from "./http";
import type { User } from "./auth";

/**
 * Resource-level rules, checked on every sensitive route:
 * - owner: their own properties; broker: properties they are assigned to; admin: everything
 * - tenant: leases they hold and the unit those leases cover
 * - facility: maintenance work (all requests are visible, only the assignee can work one)
 */
export type PropertyRow = { id: string; owner_id: string; broker_id: string | null; name: string; city: string };

export const managesProperty = (u: User, p: Pick<PropertyRow, "owner_id" | "broker_id">) =>
  u.role === "admin" || (u.role === "owner" && p.owner_id === u.id) || (u.role === "broker" && p.broker_id === u.id);

export async function propertyFor(u: User, propertyId: string, db: Db = pool) {
  const p = await q1<PropertyRow>("SELECT id, owner_id, broker_id, name, city FROM properties WHERE id = $1", [propertyId], db);
  if (!p) throw notFound("Property");
  if (!managesProperty(u, p)) throw forbidden("You do not manage this property");
  return p;
}

export async function unitProperty(unitId: string, db: Db = pool) {
  const r = await q1<PropertyRow & { unit_id: string }>(
    `SELECT p.id, p.owner_id, p.broker_id, p.name, p.city, u.id AS unit_id FROM units u JOIN properties p ON p.id = u.property_id WHERE u.id = $1`, [unitId], db);
  if (!r) throw notFound("Unit");
  return r;
}

export type LeaseRow = {
  id: string; unit_id: string; tenant_id: string; start_date: string; end_date: string; rent_cents: number; deposit_cents: number;
  status: string; renewed_from: string | null; application_id: string | null; owner_id: string; broker_id: string | null; property_id: string;
};

const LEASE_SQL = `SELECT l.id, l.unit_id, l.tenant_id, l.start_date, l.end_date, l.rent_cents, l.deposit_cents, l.status, l.renewed_from, l.application_id,
  p.owner_id, p.broker_id, p.id AS property_id
  FROM leases l JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id WHERE l.id = $1`;

export const canSeeLease = (u: User, l: Pick<LeaseRow, "tenant_id" | "owner_id" | "broker_id">) => u.id === l.tenant_id || managesProperty(u, l);

/** Loads a lease and checks the caller may see it. `lock` takes a row lock for state changes. */
export async function leaseFor(u: User, leaseId: string, db: Db = pool, lock = false) {
  if (lock) await db.query("SELECT 1 FROM leases WHERE id = $1 FOR UPDATE", [leaseId]);
  const l = await q1<LeaseRow>(LEASE_SQL, [leaseId], db);
  if (!l) throw notFound("Lease");
  if (!canSeeLease(u, l)) throw forbidden("This lease is not yours");
  return l;
}

export type DocRow = { id: string; property_id: string | null; lease_id: string | null; visibility: string; owner_id: string; broker_id: string | null; tenant_id: string | null };

/** Who may open a document. Returns the reason, which is written to the access log either way. */
export function docAccess(u: User | null, d: DocRow): { allowed: boolean; reason: string } {
  if (d.visibility === "public") return { allowed: true, reason: "public document" };
  if (!u) return { allowed: false, reason: "not signed in" };
  if (u.role === "admin") return { allowed: true, reason: "administrator" };
  if (managesProperty(u, d)) return { allowed: true, reason: u.role === "owner" ? "property owner" : "assigned broker" };
  if (d.visibility === "parties" && d.tenant_id && d.tenant_id === u.id) return { allowed: true, reason: "lease tenant" };
  return { allowed: false, reason: `${u.role} is not a party to this document` };
}
