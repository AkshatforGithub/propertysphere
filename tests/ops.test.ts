import { beforeAll, describe, expect, it } from "vitest";
import { resetDb, req, ctx } from "./helpers";
import { pool } from "@/lib/db";
import { bucket, indicators, rollUp } from "@/lib/analytics";
import * as analytics from "@/app/api/analytics/route";
import * as integrity from "@/app/api/integrity/route";
import * as audit from "@/app/api/audit/route";
import * as health from "@/app/api/health/route";

const get = async (mod: { GET: (r: Request, c: never) => Promise<Response> }, user?: string, path = "/x") => {
  const res = await mod.GET(req("GET", path, user), ctx({}) as never);
  return { status: res.status, json: await res.json() };
};
type F = { check: string; items: unknown[] };
const items = (rows: F[], check: string) => rows.find((f) => f.check === check)!.items;

describe("analytics maths on fixed input", () => {
  const p = indicators({
    id: "P", name: "Test", city: "Austin", purchase_price_cents: 100_000_000,
    units: [{ rent_cents: 200000, lease_rent_cents: 200000 }, { rent_cents: 200000, lease_rent_cents: null }],
    maintenance_12m_cents: 120000,
    arrears: [{ amount_cents: 200000, days_late: 10 }, { amount_cents: 200000, days_late: 45 }],
  });
  it("occupancy, yields, NOI and valuation", () => {
    expect(p).toMatchObject({
      occupancy_pct: 50, rent_roll_cents: 2_400_000, potential_rent_cents: 4_800_000, gross_yield_pct: 2.4,
      noi_cents: 1_800_000, net_yield_pct: 1.8, cap_rate_pct: 5.5, valuation_cents: 32_727_273, maintenance_per_unit_cents: 60000,
    });
    expect(p.arrears_cents).toEqual({ "0-30": 200000, "31-60": 200000, "61-90": 0, "90+": 0 });
  });
  it("roll-up and edge cases", () => {
    expect(rollUp([p, p])).toMatchObject({ units: 4, occupied: 2, occupancy_pct: 50, gross_yield_pct: 2.4 });
    expect(indicators({ id: "E", name: "Empty", city: "Nowhere", purchase_price_cents: 1, units: [], maintenance_12m_cents: 500, arrears: [] }))
      .toMatchObject({ occupancy_pct: 0, valuation_cents: 0, cap_rate_pct: 6 });
    expect([0, 30, 31, 60, 61, 90, 91].map(bucket)).toEqual(["0-30", "0-30", "31-60", "31-60", "61-90", "61-90", "90+"]);
  });
});

describe("portfolio, incidents and audit", () => {
  beforeAll(resetDb);

  it("scopes analytics by role; pending leases do not count as occupied", async () => {
    const olivia = await get(analytics, "u-olivia");
    expect(olivia.json.properties.map((r: { id: string }) => r.id)).toEqual(["P-1", "P-2"]);
    expect(olivia.json.totals).toMatchObject({ units: 5, occupied: 1, occupancy_pct: 20 });
    expect(olivia.json.totals.arrears_total_cents).toBe(225000);
    await pool.query("INSERT INTO leases (unit_id, tenant_id, start_date, end_date, rent_cents, deposit_cents, status) VALUES ('U-101','u-lena', current_date - 1, current_date + 300, 165000, 0, 'pending_signature')");
    expect((await get(analytics, "u-olivia")).json.totals.occupied).toBe(1);
    expect((await get(analytics, "u-admin")).json.properties.length).toBe(4);
    expect((await get(analytics, "u-sam")).status).toBe(403);
  });

  it("finds the drill incidents", async () => {
    const clean = (await get(integrity, "u-admin")).json as F[];
    for (const c of ["overlapping_leases", "document_exposure", "rent_payment_mismatch"]) expect(items(clean, c)).toEqual([]);
    // the pending lease inserted above sits on a listing still marked live
    expect(items(clean, "incorrect_availability")).toMatchObject([{ listing_id: "LST-1001" }]);
    expect(items(clean, "stuck_lease").length).toBe(1); // the pending lease above is past its start date

    await pool.query("UPDATE listings SET status = 'live' WHERE id = 'LST-1002'");
    await pool.query("UPDATE documents SET visibility = 'public' WHERE kind = 'lease'");
    await pool.query("UPDATE payments SET amount_cents = amount_cents - 100 WHERE id = (SELECT id FROM payments WHERE kind = 'rent' ORDER BY id LIMIT 1)");
    const found = (await get(integrity, "u-admin")).json as F[];
    expect((items(found, "incorrect_availability") as { listing_id: string }[]).map((x) => x.listing_id).sort()).toEqual(["LST-1001", "LST-1002"]);
    expect(items(found, "document_exposure").length).toBe(1);
    expect(items(found, "rent_payment_mismatch").length).toBe(1);
    expect((await get(integrity, "u-olivia")).status).toBe(403);
  });

  it("the audit log is append-only and paginated", async () => {
    await expect(pool.query("UPDATE audit_log SET action = 'x'")).rejects.toMatchObject({ code: "42501" });
    await expect(pool.query("DELETE FROM audit_log")).rejects.toMatchObject({ code: "42501" });
    const page = await get(audit, "u-admin", "/api/audit?entity=lease&limit=1");
    expect(page.json).toMatchObject({ total: 2, limit: 1 });
    expect((await get(audit, "u-admin", "/api/audit?limit=999")).status).toBe(400);
  });

  it("health", async () => {
    const res = await health.GET();
    expect(await res.json()).toMatchObject({ status: "ok", db: "up" });
  });
});
