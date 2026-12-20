import { beforeAll, describe, expect, it } from "vitest";
import { resetDb, call } from "./helpers";
import { pool, q, q1 } from "@/lib/db";
import { buildSchedule } from "@/lib/rent";
import * as decision from "@/app/api/applications/[id]/decision/route";
import * as sign from "@/app/api/leases/[id]/sign/route";
import * as renew from "@/app/api/leases/[id]/renew/route";
import * as cancel from "@/app/api/leases/[id]/cancel/route";
import * as end from "@/app/api/leases/[id]/end/route";
import * as deposit from "@/app/api/leases/[id]/deposit/route";
import * as pay from "@/app/api/rent/pay/route";
import * as overdue from "@/app/api/rent/mark-overdue/route";

const key = (s: string) => ({ "idempotency-key": `${s}-${crypto.randomUUID()}` });

describe("rent schedule maths", () => {
  it("pro-rates a mid-month start and end", () => {
    const s = buildSchedule("2027-01-15", "2027-03-15", 310000);
    expect(s.map((p) => [p.period_start, p.amount_cents])).toEqual([["2027-01-15", 170000], ["2027-02-01", 310000], ["2027-03-01", 140000]]);
    expect(s[0].due_date).toBe("2027-01-15");
  });
  it("whole months bill the full rent, leap February included", () => {
    expect(buildSchedule("2028-02-01", "2028-04-01", 100000).map((p) => p.amount_cents)).toEqual([100000, 100000]);
    expect(buildSchedule("2028-02-15", "2028-03-01", 290000)[0].amount_cents).toBe(150000);
  });
  it("rejects bad input", () => {
    expect(() => buildSchedule("2027-01-01", "2027-01-01", 1000)).toThrow();
    expect(() => buildSchedule("2027-01-01", "2027-02-01", 10.5)).toThrow();
  });
});

describe("lease lifecycle", () => {
  beforeAll(resetDb);
  let leaseId = "";

  it("the database refuses overlapping live leases on a unit", async () => {
    await expect(pool.query(
      "INSERT INTO leases (unit_id, tenant_id, start_date, end_date, rent_cents, deposit_cents, status) VALUES ('U-102','u-jay', current_date, current_date + 30, 1000, 0, 'pending_signature')"))
      .rejects.toMatchObject({ code: "23P01", constraint: "no_overlapping_leases" });
    // a cancelled lease does not block the dates
    await pool.query("INSERT INTO leases (unit_id, tenant_id, start_date, end_date, rent_cents, deposit_cents, status) VALUES ('U-102','u-jay', current_date, current_date + 30, 1000, 0, 'cancelled')");
  });

  it("approving an application for an occupied unit returns 409 and changes nothing", async () => {
    await pool.query("INSERT INTO applications (id, listing_id, unit_id, applicant_id, move_in, months, household, monthly_income_cents) VALUES ('APP-X','LST-1002','U-102','u-jay', current_date + 30, 12, 1, 900000)");
    const r = await call(decision, "u-priya", { decision: "approve" }, { id: "APP-X" });
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe("lease_overlap");
    expect((await q1("SELECT status FROM applications WHERE id = 'APP-X'"))!.status).toBe("submitted");
  });

  it("a declined deposit keeps the lease unsigned and logs the failed attempt", async () => {
    const a = await call(decision, "u-priya", { decision: "approve" }, { id: "APP-1001" });
    leaseId = a.json.lease.id;
    expect((await call(sign, "u-jay", {}, { id: leaseId }, key("s"))).status).toBe(403);
    expect((await call(sign, "u-lena", {}, { id: leaseId })).json.error.code).toBe("idempotency_key_required");
    const k = key("dep");
    const r = await call(sign, "u-lena", { simulate: "fail" }, { id: leaseId }, k);
    expect(r.status).toBe(402);
    expect((await q1("SELECT status FROM leases WHERE id = $1", [leaseId]))!.status).toBe("pending_signature");
    expect((await q1("SELECT status FROM payments WHERE idempotency_key = $1", [k["idempotency-key"]]))!.status).toBe("failed");
    expect((await q1<{ n: number }>("SELECT count(*)::int AS n FROM rent_schedule WHERE lease_id = $1", [leaseId]))!.n).toBe(0);
  });

  it("signing + deposit activates the lease, lets the listing and builds the schedule; replay is safe", async () => {
    const k = key("dep");
    const r = await call(sign, "u-lena", { occupants: [{ name: "Max Fischer", relation: "child" }] }, { id: leaseId }, k);
    expect(r.status).toBe(201);
    expect(r.json.lease.status).toBe("active");
    expect(r.json.lease.signature_ref).toMatch(/^sbx_sig_/);
    const again = await call(sign, "u-lena", {}, { id: leaseId }, k);
    expect(again.status).toBe(200);
    expect(again.json.replay).toBe(true);
    expect((await q1("SELECT status FROM listings WHERE id = 'LST-1001'"))!.status).toBe("let");
    expect((await q1("SELECT status FROM deposits WHERE lease_id = $1", [leaseId]))!.status).toBe("held");
    expect((await q<{ n: number }>("SELECT count(*)::int AS n FROM rent_schedule WHERE lease_id = $1", [leaseId]))[0].n).toBe(12);
    expect((await q("SELECT 1 FROM payments WHERE lease_id = $1 AND kind = 'deposit' AND status = 'succeeded'", [leaseId])).length).toBe(1);
  });

  it("rent: exact amount only, paid once, replay returns the stored payment", async () => {
    const p = (await q1<{ id: number; amount_cents: number }>("SELECT id, amount_cents FROM rent_schedule WHERE lease_id = 'L-1001' AND status = 'overdue' LIMIT 1"))!;
    const id = Number(p.id);
    const mismatch = await call(pay, "u-sam", { schedule_id: id, amount_cents: p.amount_cents - 1 }, {}, key("r"));
    expect(mismatch.status).toBe(422);
    expect(mismatch.json.error.code).toBe("amount_mismatch");
    expect((await call(pay, "u-nina", { schedule_id: id, amount_cents: p.amount_cents }, {}, key("r"))).status).toBe(403);
    const k1 = key("r"), k2 = key("r");
    const [a, b] = await Promise.all([
      call(pay, "u-sam", { schedule_id: id, amount_cents: p.amount_cents }, {}, k1),
      call(pay, "u-sam", { schedule_id: id, amount_cents: p.amount_cents }, {}, k2),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const winner = a.status === 201 ? k1 : k2;
    const replay = await call(pay, "u-sam", { schedule_id: id, amount_cents: p.amount_cents }, {}, winner);
    expect(replay.status).toBe(200);
    expect(replay.json.replay).toBe(true);
    expect((await q("SELECT 1 FROM payments WHERE schedule_id = $1 AND status = 'succeeded'", [id])).length).toBe(1);
  });

  it("a payment timeout charges nothing", async () => {
    const p = (await q1<{ id: number; amount_cents: number }>("SELECT id, amount_cents FROM rent_schedule WHERE lease_id = 'L-1001' AND status = 'due' ORDER BY due_date LIMIT 1"))!;
    const r = await call(pay, "u-sam", { schedule_id: Number(p.id), amount_cents: p.amount_cents, simulate: "timeout" }, {}, key("t"));
    expect(r.status).toBe(504);
    expect((await q1("SELECT status FROM rent_schedule WHERE id = $1", [p.id]))!.status).toBe("due");
  });

  it("renewal: capped rent rise, one at a time, carries the deposit over", async () => {
    expect((await call(renew, "u-priya", { months: 12, rent_cents: 300000 }, { id: "L-1001" })).json.error.code).toBe("rent_increase_too_high");
    const r = await call(renew, "u-priya", { months: 12, rent_cents: 240000 }, { id: "L-1001" });
    expect(r.status).toBe(200);
    expect(r.json.status).toBe("pending_signature");
    expect((await call(renew, "u-olivia", { months: 6 }, { id: "L-1001" })).json.error.code).toBe("renewal_exists");
    const s = await call(sign, "u-sam", {}, { id: r.json.id }, key("ren"));
    expect(s.status).toBe(201);
    expect((await q1("SELECT lease_id FROM deposits WHERE amount_cents = 225000 AND status = 'held' AND lease_id IN ('L-1001', $1)", [r.json.id]))!.lease_id).toBe(r.json.id);
  });

  it("cancelling an unsigned lease releases the reservation", async () => {
    const r = await call(renew, "u-marcus", { months: 6 }, { id: "L-1002" });
    expect((await call(cancel, "u-nina", { reason: "no" }, { id: r.json.id })).status).toBe(403);
    expect((await call(cancel, "u-marcus", { reason: "Tenant declined" }, { id: r.json.id })).json.status).toBe("cancelled");
    expect((await call(cancel, "u-marcus", { reason: "again" }, { id: r.json.id })).json.error.code).toBe("invalid_transition");
  });

  it("ending a lease relists the unit; the deposit is settled once with capped deductions", async () => {
    expect((await call(deposit, "u-marcus", {}, { id: "L-1002" })).json.error.code).toBe("lease_not_ended");
    const e = await call(end, "u-marcus", { reason: "Moving abroad" }, { id: "L-1002" });
    expect(e.json.status).toBe("ended");
    expect((await q1("SELECT status FROM listings WHERE id = 'LST-1006'"))!.status).toBe("live");
    const over = await call(deposit, "u-marcus", { deductions: [{ reason: "Paint", amount_cents: 200000 }] }, { id: "L-1002" });
    expect(over.json.error.code).toBe("deductions_exceed_deposit");
    const ok = await call(deposit, "u-marcus", { deductions: [{ reason: "Carpet cleaning", amount_cents: 25000 }] }, { id: "L-1002" });
    expect(ok.json).toMatchObject({ status: "partially_refunded", refund_cents: 145000, deducted: 25000 });
    expect((await call(deposit, "u-marcus", {}, { id: "L-1002" })).json.error.code).toBe("already_settled");
  });

  it("mark overdue is one statement and idempotent", async () => {
    await pool.query("UPDATE rent_schedule SET due_date = current_date - 3 WHERE id = (SELECT id FROM rent_schedule WHERE status = 'due' ORDER BY due_date LIMIT 1)");
    const first = await call(overdue, "u-admin", {});
    expect(first.json.marked_overdue).toBeGreaterThan(0);
    expect((await call(overdue, "u-admin", {})).json.marked_overdue).toBe(0);
    expect((await call(overdue, "u-sam", {})).status).toBe(403);
  });
});
