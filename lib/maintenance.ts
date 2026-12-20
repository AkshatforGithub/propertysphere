import { z } from "zod";
import { audit, q, q1, tx, type Db } from "./db";
import { conflict, forbidden, notFound, unprocessable } from "./http";
import { managesProperty, unitProperty } from "./access";
import { notify } from "./notify";
import type { User } from "./auth";

/**
 * Maintenance requests move open → assigned → in_progress → resolved → closed (or cancelled before work starts).
 * Urgent requests are assigned straight away to the facility manager with the fewest open jobs.
 */
export const NEXT: Record<string, string[]> = {
  open: ["assigned", "cancelled"],
  assigned: ["assigned", "in_progress", "cancelled"],
  in_progress: ["resolved"],
  resolved: ["closed", "assigned"],
};

export const createSchema = z.object({
  unit_id: z.string().min(1),
  title: z.string().trim().min(4).max(100),
  description: z.string().trim().min(10).max(2000),
  category: z.enum(["plumbing", "electrical", "heating_cooling", "appliance", "structural", "other"]),
  priority: z.enum(["low", "normal", "urgent"]).default("normal"),
});

async function leastLoaded(db: Db) {
  const r = await q1<{ id: string }>(
    `SELECT u.id FROM users u LEFT JOIN maintenance_requests m ON m.assignee_id = u.id AND m.status IN ('assigned','in_progress')
     WHERE u.role = 'facility' GROUP BY u.id ORDER BY count(m.id), u.id LIMIT 1`, [], db);
  if (!r) throw conflict("No facility manager is available", "no_facility_manager");
  return r.id;
}

export async function createRequest(u: User, raw: unknown) {
  const b = createSchema.parse(raw);
  return tx(async (c) => {
    const p = await unitProperty(b.unit_id, c);
    let leaseId: string | null = null;
    if (u.role === "tenant") {
      const l = await q1<{ id: string }>("SELECT id FROM leases WHERE unit_id = $1 AND tenant_id = $2 AND status = 'active' AND current_date < end_date", [b.unit_id, u.id], c);
      if (!l) throw forbidden("You can report issues only for a home you are renting");
      leaseId = l.id;
    } else if (!(u.role === "facility" || managesProperty(u, p))) throw forbidden("You do not manage this unit");
    const assignee = b.priority === "urgent" ? await leastLoaded(c) : null;
    const row = await q1<{ id: string }>(
      `INSERT INTO maintenance_requests (unit_id, lease_id, reported_by, title, description, category, priority, status, assignee_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [b.unit_id, leaseId, u.id, b.title, b.description, b.category, b.priority, assignee ? "assigned" : "open", assignee], c);
    await audit(c, "maintenance", row!.id, "reported", u.id, { priority: b.priority, assignee });
    await notify(c, assignee ?? p.broker_id ?? p.owner_id, `${b.priority === "urgent" ? "URGENT: " : ""}${b.title}`, `${p.name}: ${b.description}`, b.priority === "urgent" ? "sms" : "email");
    return row;
  });
}

const LIST = `SELECT m.*, un.label, p.id AS property_id, p.name AS property_name, r.name AS reporter_name, a.name AS assignee_name
  FROM maintenance_requests m JOIN units un ON un.id = m.unit_id JOIN properties p ON p.id = un.property_id
  JOIN users r ON r.id = m.reported_by LEFT JOIN users a ON a.id = m.assignee_id`;
const ORDER = `ORDER BY m.status IN ('closed','cancelled'), CASE m.priority WHEN 'urgent' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, m.created_at`;

export function listRequests(u: User) {
  if (u.role === "tenant") return q(`${LIST} WHERE m.reported_by = $1 ${ORDER}`, [u.id]);
  if (u.role === "facility" || u.role === "admin") return q(`${LIST} ${ORDER}`);
  return q(`${LIST} WHERE p.owner_id = $1 OR p.broker_id = $1 ${ORDER}`, [u.id]);
}

export const actionSchema = z.object({
  status: z.enum(["assigned", "in_progress", "resolved", "closed", "cancelled"]),
  assignee_id: z.string().optional(),
  cost_cents: z.number().int().min(0).max(10_000_000).optional(),
  resolution: z.string().trim().max(1000).optional(),
});

type Req = { id: string; unit_id: string; reported_by: string; assignee_id: string | null; status: string; title: string };

export async function updateRequest(u: User, id: string, raw: unknown) {
  const b = actionSchema.parse(raw);
  return tx(async (c) => {
    const m = await q1<Req>("SELECT * FROM maintenance_requests WHERE id = $1 FOR UPDATE", [id], c);
    if (!m) throw notFound("Maintenance request");
    const p = await unitProperty(m.unit_id, c);
    const manager = managesProperty(u, p);
    const isAssignee = m.assignee_id === u.id;
    const isReporter = m.reported_by === u.id;
    if (!NEXT[m.status]?.includes(b.status)) throw conflict(`A ${m.status} request cannot move to ${b.status}`, "invalid_transition");

    const sets: string[] = ["status = $2", "updated_at = now()"];
    const args: unknown[] = [id, b.status];
    switch (b.status) {
      case "assigned": {
        if (!(u.role === "facility" || manager)) throw forbidden("Only facility staff or the property's managers assign work");
        let who = b.assignee_id;
        if (who) {
          const ok = await q1("SELECT 1 FROM users WHERE id = $1 AND role = 'facility'", [who], c);
          if (!ok) throw unprocessable("Assignee must be a facility manager", "bad_assignee");
        } else who = await leastLoaded(c);
        args.push(who); sets.push(`assignee_id = $${args.length}`);
        await notify(c, who, `Job assigned: ${m.title}`, `${p.name}, ${m.unit_id}`);
        break;
      }
      case "in_progress":
        if (!isAssignee) throw forbidden("Only the assigned facility manager can start this job");
        break;
      case "resolved":
        if (!isAssignee) throw forbidden("Only the assigned facility manager can resolve this job");
        if (b.cost_cents === undefined || !b.resolution || b.resolution.length < 3) throw unprocessable("Record the work done and its cost", "resolution_required");
        args.push(b.cost_cents, b.resolution); sets.push(`cost_cents = $${args.length - 1}`, `resolution = $${args.length}`, "resolved_at = now()");
        await notify(c, m.reported_by, `Fixed: ${m.title}`, b.resolution);
        break;
      case "closed":
        if (!(isReporter || manager)) throw forbidden("The reporter or the property's managers close a request");
        break;
      case "cancelled":
        if (!(isReporter || manager)) throw forbidden("The reporter or the property's managers cancel a request");
        break;
    }
    const row = await q1(`UPDATE maintenance_requests SET ${sets.join(", ")} WHERE id = $1 RETURNING *`, args, c);
    await audit(c, "maintenance", id, b.status, u.id, { from: m.status, cost_cents: b.cost_cents ?? null });
    return row;
  });
}
