import { route } from "@/lib/http";
import { getUser } from "@/lib/auth";
import { q1 } from "@/lib/db";

/** Current demo user plus their tenancy state: a tenant only counts as "active" once a lease is signed and running. */
export const GET = route(async (req) => {
  const u = await getUser(req);
  const lease = u.role === "tenant"
    ? await q1("SELECT id, status FROM leases WHERE tenant_id = $1 AND status = 'active' AND current_date < end_date ORDER BY start_date LIMIT 1", [u.id])
    : null;
  return { ...u, tenancy: u.role === "tenant" ? (lease ? "active" : "prospective") : null };
});
