import { q } from "./db";
import type { User } from "./auth";

/**
 * Portfolio indicators with the assumptions stated next to the numbers. They are indicators for a person
 * to read, not appraisals.
 *  - Occupancy: units with an active, signed lease covering today ÷ all units. Reserved (unsigned) units count as vacant.
 *  - Rent roll: monthly rent of active leases × 12.
 *  - Gross yield: rent roll ÷ purchase price.
 *  - NOI: rent roll × (1 − operating cost ratio) − maintenance spend over the last 12 months.
 *  - Net yield: NOI ÷ purchase price.  Valuation: NOI ÷ city cap rate (income approach).
 *  - Arrears: unpaid periods past due, bucketed by days late.
 */
export const ASSUMPTIONS = {
  operating_cost_ratio: 0.2,
  cap_rates: { Austin: 0.055, Denver: 0.0575 } as Record<string, number>,
  default_cap_rate: 0.06,
};

export type PropertyInput = {
  id: string; name: string; city: string; purchase_price_cents: number;
  units: { rent_cents: number; lease_rent_cents: number | null }[];
  maintenance_12m_cents: number;
  arrears: { amount_cents: number; days_late: number }[];
};

const pct = (n: number) => Math.round(n * 10000) / 100;
export const BUCKETS = ["0-30", "31-60", "61-90", "90+"] as const;
export const bucket = (days: number) => (days <= 30 ? "0-30" : days <= 60 ? "31-60" : days <= 90 ? "61-90" : "90+");

export function indicators(p: PropertyInput) {
  const units = p.units.length;
  const occupied = p.units.filter((u) => u.lease_rent_cents !== null).length;
  const rentRoll = p.units.reduce((s, u) => s + (u.lease_rent_cents ?? 0), 0) * 12;
  const potential = p.units.reduce((s, u) => s + u.rent_cents, 0) * 12;
  const noi = Math.round(rentRoll * (1 - ASSUMPTIONS.operating_cost_ratio)) - p.maintenance_12m_cents;
  const cap = ASSUMPTIONS.cap_rates[p.city] ?? ASSUMPTIONS.default_cap_rate;
  const arrears = Object.fromEntries(BUCKETS.map((b) => [b, 0])) as Record<(typeof BUCKETS)[number], number>;
  for (const a of p.arrears) arrears[bucket(a.days_late)] += a.amount_cents;
  return {
    id: p.id, name: p.name, city: p.city, units, occupied,
    occupancy_pct: units ? pct(occupied / units) : 0,
    rent_roll_cents: rentRoll,
    potential_rent_cents: potential,
    gross_yield_pct: pct(rentRoll / p.purchase_price_cents),
    noi_cents: noi,
    net_yield_pct: pct(noi / p.purchase_price_cents),
    cap_rate_pct: pct(cap),
    valuation_cents: noi > 0 ? Math.round(noi / cap) : 0,
    purchase_price_cents: p.purchase_price_cents,
    maintenance_12m_cents: p.maintenance_12m_cents,
    maintenance_per_unit_cents: units ? Math.round(p.maintenance_12m_cents / units) : 0,
    arrears_cents: arrears,
    arrears_total_cents: p.arrears.reduce((s, a) => s + a.amount_cents, 0),
  };
}

export function rollUp(rows: ReturnType<typeof indicators>[]) {
  const sum = (k: "units" | "occupied" | "rent_roll_cents" | "noi_cents" | "valuation_cents" | "purchase_price_cents" | "maintenance_12m_cents" | "arrears_total_cents") =>
    rows.reduce((s, r) => s + r[k], 0);
  const price = sum("purchase_price_cents");
  return {
    properties: rows.length, units: sum("units"), occupied: sum("occupied"),
    occupancy_pct: sum("units") ? pct(sum("occupied") / sum("units")) : 0,
    rent_roll_cents: sum("rent_roll_cents"), noi_cents: sum("noi_cents"), valuation_cents: sum("valuation_cents"),
    gross_yield_pct: price ? pct(sum("rent_roll_cents") / price) : 0,
    net_yield_pct: price ? pct(sum("noi_cents") / price) : 0,
    maintenance_12m_cents: sum("maintenance_12m_cents"), arrears_total_cents: sum("arrears_total_cents"),
    arrears_cents: Object.fromEntries(BUCKETS.map((b) => [b, rows.reduce((s, r) => s + r.arrears_cents[b], 0)])),
  };
}

/** Indicators for the caller's portfolio: owners see their own, brokers their assigned properties, admins all. */
export async function portfolio(u: User) {
  const scope = "($1 = 'admin' OR p.owner_id = $2 OR p.broker_id = $2)";
  const args = [u.role, u.id];
  const [props, units, maint, arrears] = await Promise.all([
    q<{ id: string; name: string; city: string; purchase_price_cents: string }>(`SELECT p.id, p.name, p.city, p.purchase_price_cents FROM properties p WHERE ${scope} ORDER BY p.id`, args),
    q<{ property_id: string; rent_cents: number; lease_rent_cents: number | null }>(
      `SELECT un.property_id, un.rent_cents,
              (SELECT l.rent_cents FROM leases l WHERE l.unit_id = un.id AND l.status = 'active' AND current_date >= l.start_date AND current_date < l.end_date LIMIT 1) AS lease_rent_cents
       FROM units un JOIN properties p ON p.id = un.property_id WHERE ${scope}`, args),
    q<{ property_id: string; cents: number }>(
      `SELECT un.property_id, COALESCE(sum(m.cost_cents), 0)::int AS cents FROM maintenance_requests m JOIN units un ON un.id = m.unit_id JOIN properties p ON p.id = un.property_id
       WHERE ${scope} AND m.resolved_at > now() - interval '12 months' GROUP BY un.property_id`, args),
    q<{ property_id: string; amount_cents: number; days_late: number }>(
      `SELECT un.property_id, r.amount_cents, (current_date - r.due_date) AS days_late FROM rent_schedule r JOIN leases l ON l.id = r.lease_id
       JOIN units un ON un.id = l.unit_id JOIN properties p ON p.id = un.property_id
       WHERE ${scope} AND r.status <> 'paid' AND r.due_date < current_date`, args),
  ]);
  const rows = props.map((p) => indicators({
    id: p.id, name: p.name, city: p.city, purchase_price_cents: Number(p.purchase_price_cents),
    units: units.filter((x) => x.property_id === p.id),
    maintenance_12m_cents: maint.find((m) => m.property_id === p.id)?.cents ?? 0,
    arrears: arrears.filter((a) => a.property_id === p.id),
  }));
  return { totals: rollUp(rows), properties: rows, assumptions: ASSUMPTIONS, note: "Indicators only, from the system of record. Not an appraisal." };
}
