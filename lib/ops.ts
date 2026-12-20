import { z } from "zod";
import { q } from "./db";

type Finding = { check: string; title: string; severity: "high" | "medium" | "low"; hint: string; items: Record<string, unknown>[] };

/**
 * Incident checks for the admin desk. Each is the query a person would run while investigating one of the
 * drill scenarios: wrong availability, duplicate applications, rent payment mismatches, document exposure,
 * and lease workflows that stalled or failed.
 */
export async function integrity(): Promise<Finding[]> {
  const [overlap, availability, dupApps, payMismatch, exposure, denied, stuck, failed] = await Promise.all([
    q(`SELECT a.unit_id, a.id AS lease_a, b.id AS lease_b FROM leases a JOIN leases b ON a.unit_id = b.unit_id AND a.id < b.id
       WHERE a.status IN ('active','pending_signature') AND b.status IN ('active','pending_signature')
         AND daterange(a.start_date, a.end_date) && daterange(b.start_date, b.end_date)`),
    q(`SELECT l.id AS listing_id, l.unit_id, l.status AS listing_status,
              (SELECT string_agg(le.id || ':' || le.status, ', ') FROM leases le WHERE le.unit_id = l.unit_id AND le.status IN ('active','pending_signature') AND current_date < le.end_date) AS live_leases
       FROM listings l WHERE l.status <> 'closed' AND (
         (l.status = 'live' AND EXISTS (SELECT 1 FROM leases le WHERE le.unit_id = l.unit_id AND le.status IN ('active','pending_signature') AND current_date >= le.start_date AND current_date < le.end_date))
         OR (l.status = 'let' AND NOT EXISTS (SELECT 1 FROM leases le WHERE le.unit_id = l.unit_id AND le.status = 'active' AND current_date < le.end_date))
         OR (l.status = 'reserved' AND NOT EXISTS (SELECT 1 FROM leases le WHERE le.unit_id = l.unit_id AND le.status = 'pending_signature')))`),
    q(`SELECT unit_id, applicant_id, count(*)::int AS open_applications FROM applications WHERE status = 'submitted' GROUP BY 1, 2 HAVING count(*) > 1
       UNION ALL
       SELECT unit_id, NULL, count(*)::int FROM applications a WHERE status = 'approved'
         AND NOT EXISTS (SELECT 1 FROM leases l WHERE l.application_id = a.id) GROUP BY unit_id`),
    q(`SELECT r.id AS schedule_id, r.lease_id, r.status, r.amount_cents AS due_cents,
              COALESCE(sum(p.amount_cents) FILTER (WHERE p.status = 'succeeded'), 0)::int AS paid_cents,
              count(p.id) FILTER (WHERE p.status = 'succeeded')::int AS payments
       FROM rent_schedule r LEFT JOIN payments p ON p.schedule_id = r.id GROUP BY r.id
       HAVING (r.status = 'paid' AND COALESCE(sum(p.amount_cents) FILTER (WHERE p.status = 'succeeded'), 0) <> r.amount_cents)
           OR (r.status <> 'paid' AND count(p.id) FILTER (WHERE p.status = 'succeeded') > 0)
           OR count(p.id) FILTER (WHERE p.status = 'succeeded') > 1`),
    q(`SELECT id AS document_id, name, kind, visibility FROM documents WHERE visibility = 'public' AND kind IN ('lease','id_proof','invoice')`),
    q(`SELECT g.document_id, d.name, g.user_id, g.reason, g.at FROM document_access_log g JOIN documents d ON d.id = g.document_id
       WHERE NOT g.allowed AND g.at > now() - interval '30 days' ORDER BY g.at DESC LIMIT 50`),
    q(`SELECT id AS lease_id, unit_id, tenant_id, start_date, (now()::date - created_at::date) AS days_waiting FROM leases
       WHERE status = 'pending_signature' AND (created_at < now() - interval '7 days' OR start_date < current_date)`),
    q(`SELECT id AS payment_id, lease_id, kind, amount_cents, error, created_at FROM payments WHERE status = 'failed' AND created_at > now() - interval '30 days' ORDER BY created_at DESC`),
  ]);
  return [
    { check: "overlapping_leases", title: "Units with overlapping live leases", severity: "high", hint: "Should be impossible: the no_overlapping_leases constraint blocks it.", items: overlap },
    { check: "incorrect_availability", title: "Listings whose status disagrees with the leases", severity: "high", hint: "Live while let, let without an active lease, or reserved without a pending lease.", items: availability },
    { check: "document_exposure", title: "Private documents marked public", severity: "high", hint: "Lease, ID and invoice files must never be public.", items: exposure },
    { check: "rent_payment_mismatch", title: "Rent periods whose payments do not add up", severity: "high", hint: "Paid with the wrong total, paid twice, or a payment on an unpaid period.", items: payMismatch },
    { check: "duplicate_application", title: "Duplicate or orphaned applications", severity: "medium", hint: "More than one open application per person and unit, or approved without a lease.", items: dupApps },
    { check: "stuck_lease", title: "Leases waiting for signature too long", severity: "medium", hint: "Unsigned for 7+ days or past the start date; cancel to release the unit.", items: stuck },
    { check: "failed_payment", title: "Failed payment attempts (30 days)", severity: "low", hint: "Declines and timeouts; nothing was charged.", items: failed },
    { check: "denied_document_access", title: "Refused document access (30 days)", severity: "low", hint: "Each refused download is logged with the reason.", items: denied },
  ];
}

const auditSchema = z.object({
  entity: z.string().optional(),
  entity_id: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export async function auditTrail(raw: Record<string, string>) {
  const f = auditSchema.parse(raw);
  const args: unknown[] = [f.entity ?? null, f.entity_id ?? null];
  const where = "WHERE ($1::text IS NULL OR a.entity = $1) AND ($2::text IS NULL OR a.entity_id = $2)";
  const [total] = await q<{ n: number }>(`SELECT count(*)::int AS n FROM audit_log a ${where}`, args);
  const data = await q(
    `SELECT a.*, u.name AS actor_name, u.role AS actor_role FROM audit_log a LEFT JOIN users u ON u.id = a.actor ${where}
     ORDER BY a.at DESC, a.id DESC LIMIT $3 OFFSET $4`, [...args, f.limit, f.offset]);
  return { data, total: total.n, limit: f.limit, offset: f.offset };
}
