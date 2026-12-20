import { beforeAll, describe, expect, it } from "vitest";
import { resetDb, req, ctx, call } from "./helpers";
import { boundingBox, haversineKm, median } from "@/lib/geo";
import * as search from "@/app/api/listings/route";
import * as one from "@/app/api/listings/[id]/route";
import * as status from "@/app/api/listings/[id]/status/route";
import * as units from "@/app/api/properties/[id]/units/route";

const get = async (mod: { GET: (r: Request, c: never) => Promise<Response> }, path: string, user?: string, params: Record<string, string> = {}) => {
  const res = await mod.GET(req("GET", path, user), ctx(params) as never);
  return { status: res.status, json: await res.json() };
};

describe("geo", () => {
  it("haversine on a known pair (Austin to Denver is about 1240 km)", () => {
    const d = haversineKm({ lat: 30.2672, lng: -97.7431 }, { lat: 39.7392, lng: -104.9903 });
    expect(d).toBeGreaterThan(1230);
    expect(d).toBeLessThan(1250);
    expect(haversineKm({ lat: 10, lng: 10 }, { lat: 10, lng: 10 })).toBe(0);
  });
  it("bounding box contains every point on the radius", () => {
    const c = { lat: 39.74, lng: -104.99 };
    const b = boundingBox(c, 10);
    for (const deg of [0, 90, 180, 270]) {
      const p = { lat: c.lat + (deg === 0 ? 0.0899 : deg === 180 ? -0.0899 : 0), lng: c.lng + (deg === 90 ? 0.1168 : deg === 270 ? -0.1168 : 0) };
      expect(haversineKm(c, p)).toBeLessThanOrEqual(10.01);
      expect(p.lat).toBeGreaterThanOrEqual(b.minLat);
      expect(p.lng).toBeLessThanOrEqual(b.maxLng);
    }
  });
  it("median", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(3);
    expect(median([])).toBe(0);
  });
  it("benchmark: 10k distance calls stay fast", () => {
    const t = performance.now();
    for (let i = 0; i < 10000; i++) haversineKm({ lat: 30 + i / 1e4, lng: -97 }, { lat: 30.3, lng: -97.7 });
    expect(performance.now() - t).toBeLessThan(200);
  });
});

describe("listings", () => {
  beforeAll(resetDb);

  it("searches live listings near Austin, closest first, let units hidden", async () => {
    const r = await get(search, "/api/listings?city=austin&radius_km=15");
    expect(r.status).toBe(200);
    const ids = r.json.data.map((h: { id: string }) => h.id);
    expect(ids).toContain("LST-1001");
    expect(ids).not.toContain("LST-1002");
    expect(ids.some((i: string) => ["LST-1007", "LST-1009"].includes(i))).toBe(false);
    const d = r.json.data.map((h: { distance_km: number }) => h.distance_km);
    expect([...d].sort((a, b) => a - b)).toEqual(d);
  });

  it("filters by beds and rent, rejects bad input", async () => {
    const r = await get(search, "/api/listings?beds=3&max_rent=2880");
    expect(r.json.data.map((h: { id: string }) => h.id)).toEqual(["LST-1005"]);
    expect((await get(search, "/api/listings?lat=30")).status).toBe(400);
    expect((await get(search, "/api/listings?min_rent=3000&max_rent=1000")).status).toBe(400);
  });

  it("hides drafts from the public but shows them to the owner", async () => {
    expect((await get(one, "/x", undefined, { id: "LST-1010" })).status).toBe(404);
    const own = await get(one, "/x", "u-marcus", { id: "LST-1010" });
    expect(own.status).toBe(200);
    expect(own.json.can_manage).toBe(true);
  });

  it("only managers change status, and only along allowed transitions", async () => {
    expect((await call(status, "u-olivia", { status: "live" }, { id: "LST-1010" })).status).toBe(403);
    expect((await call(status, "u-marcus", { status: "live" }, { id: "LST-1010" })).status).toBe(200);
    const bad = await call(status, "u-priya", { status: "live" }, { id: "LST-1002" });
    expect(bad.status).toBe(409);
    expect(bad.json.error.code).toBe("invalid_transition");
  });

  it("validates new units", async () => {
    const bad = await call(units, "u-olivia", { label: "X", beds: 1, baths: 1, sqft: 500, rent_cents: 100000, deposit_cents: 900000 }, { id: "P-1" });
    expect(bad.status).toBe(400);
    expect((await call(units, "u-marcus", { label: "X", beds: 1, baths: 1, sqft: 500, rent_cents: 100000, deposit_cents: 100000 }, { id: "P-1" })).status).toBe(403);
    expect((await call(units, "u-olivia", { label: "Apt 301", beds: 1, baths: 1, sqft: 600, rent_cents: 150000, deposit_cents: 150000 }, { id: "P-1" })).status).toBe(201);
  });
});
