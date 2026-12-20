import { beforeAll, describe, expect, it } from "vitest";
import { resetDb, call, req, ctx } from "./helpers";
import { q1 } from "@/lib/db";
import * as inquiries from "@/app/api/inquiries/route";
import * as reply from "@/app/api/inquiries/[id]/reply/route";
import * as visits from "@/app/api/visits/route";
import * as applications from "@/app/api/applications/route";
import * as decision from "@/app/api/applications/[id]/decision/route";
import * as withdraw from "@/app/api/applications/[id]/withdraw/route";
import * as me from "@/app/api/me/route";

const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
const slot = (n: number) => { const d = new Date(Date.now() + n * 86400_000); d.setUTCHours(16, 0, 0, 0); return d.toISOString(); };
const nextMonth = () => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10); };

describe("inquiry → viewing → application → approval", () => {
  beforeAll(resetDb);

  it("tenant asks, broker replies, other users cannot reply", async () => {
    const r = await call(inquiries, "u-jay", { listing_id: "LST-1003", message: "Is parking included?" });
    expect(r.status).toBe(201);
    expect((await call(reply, "u-marcus", { reply: "No" }, { id: r.json.id })).status).toBe(403);
    const ok = await call(reply, "u-priya", { reply: "Street parking only." }, { id: r.json.id });
    expect(ok.json.status).toBe("answered");
    expect((await call(inquiries, "u-olivia", { listing_id: "LST-1003", message: "hello there" })).status).toBe(403);
  });

  it("books a viewing; the same slot cannot be taken twice; bad slots rejected", async () => {
    expect((await call(visits, "u-jay", { listing_id: "LST-1001", slot: slot(2) })).status).toBe(201);
    const clash = await call(visits, "u-lena", { listing_id: "LST-1001", slot: slot(2) });
    expect(clash.status).toBe(409);
    expect(clash.json.error.code).toBe("slot_taken");
    expect((await call(visits, "u-lena", { listing_id: "LST-1001", slot: slot(-1) })).json.error.code).toBe("slot_in_past");
    expect((await call(visits, "u-lena", { listing_id: "LST-1001", slot: "tomorrow" })).status).toBe(400);
  });

  it("blocks duplicate applications and early move-in", async () => {
    const first = await call(applications, "u-jay", { listing_id: "LST-1001", move_in: nextMonth(), months: 12, household: 2, monthly_income_cents: 500000 });
    expect(first.status).toBe(201);
    const dup = await call(applications, "u-jay", { listing_id: "LST-1001", move_in: nextMonth(), months: 6, household: 2, monthly_income_cents: 500000 });
    expect(dup.status).toBe(409);
    expect(dup.json.error.code).toBe("duplicate_application");
    const early = await call(applications, "u-jay", { listing_id: "LST-1004", move_in: day(1), months: 12, household: 2, monthly_income_cents: 500000 });
    expect(early.json.error.code).toBe("move_in_too_early");
    expect((await call(applications, "u-jay", { listing_id: "LST-1004", move_in: day(20), months: 3, household: 2, monthly_income_cents: 1 })).status).toBe(400);
  });

  it("rejection needs a reason; only the property's managers decide", async () => {
    expect((await call(decision, "u-marcus", { decision: "approve" }, { id: "APP-1001" })).status).toBe(403);
    expect((await call(decision, "u-sam", { decision: "approve" }, { id: "APP-1001" })).status).toBe(403);
    expect((await call(decision, "u-priya", { decision: "reject" }, { id: "APP-1001" })).json.error.code).toBe("reason_required");
  });

  it("approval creates a pending lease, reserves the listing and rejects competing applications", async () => {
    const jay = await q1<{ id: string }>("SELECT id FROM applications WHERE applicant_id = 'u-jay' AND unit_id = 'U-101'");
    const [a, b] = await Promise.all([
      call(decision, "u-priya", { decision: "approve" }, { id: "APP-1001" }),
      call(decision, "u-olivia", { decision: "approve" }, { id: "APP-1001" }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const won = a.status === 200 ? a.json : b.json;
    expect(won.lease.status).toBe("pending_signature");
    expect(won.auto_rejected).toEqual([jay!.id]);
    expect((await q1("SELECT status FROM listings WHERE id = 'LST-1001'"))!.status).toBe("reserved");
    expect((await call(withdraw, "u-jay", {}, { id: jay!.id })).json.error.code).toBe("invalid_transition");
  });

  it("a pending lease is not a tenancy", async () => {
    const res = await me.GET(req("GET", "/api/me", "u-lena"), ctx({}) as never);
    expect((await res.json()).tenancy).toBe("prospective");
    const r = await call(applications, "u-jay", { listing_id: "LST-1001", move_in: nextMonth(), months: 12, household: 1, monthly_income_cents: 1 });
    expect(r.json.error.code).toBe("listing_closed");
  });
});
