import { beforeAll, describe, expect, it } from "vitest";
import { resetDb, call, req, ctx } from "./helpers";
import { q, q1 } from "@/lib/db";
import * as mr from "@/app/api/maintenance/route";
import * as mrOne from "@/app/api/maintenance/[id]/route";
import * as docs from "@/app/api/documents/route";
import * as doc from "@/app/api/documents/[id]/route";

const form = (user: string, fields: Record<string, string>, content = "hello", type = "text/plain") => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  fd.set("file", new File([content], "f.txt", { type }));
  return new Request("http://test/api/documents", { method: "POST", headers: { "x-demo-user": user }, body: fd });
};
const open = async (id: string, user?: string) => (await doc.GET(req("GET", "/x", user), ctx({ id }) as never)).status;

describe("maintenance", () => {
  beforeAll(resetDb);

  it("tenants report only for the home they rent; urgent jobs auto-assign to the least-loaded manager", async () => {
    expect((await call(mr, "u-sam", { unit_id: "U-31", title: "Broken lock", description: "Front door lock is jammed", category: "structural" })).status).toBe(403);
    expect((await call(mr, "u-sam", { unit_id: "U-102", title: "x", description: "short", category: "other" })).status).toBe(400);
    const r = await call(mr, "u-sam", { unit_id: "U-102", title: "No hot water", description: "Water heater stopped this morning", category: "plumbing", priority: "urgent" });
    expect(r.status).toBe(201);
    expect(r.json.status).toBe("assigned");
    expect(r.json.assignee_id).toBe("u-dana"); // Carlos already has MR-1001 in progress
  });

  it("walks the status machine with the right person at each step", async () => {
    expect((await call(mrOne, "u-carlos", { status: "resolved" }, { id: "MR-1002" })).json.error.code).toBe("invalid_transition");
    expect((await call(mrOne, "u-sam", { status: "assigned" }, { id: "MR-1002" })).status).toBe(403);
    const a = await call(mrOne, "u-carlos", { status: "assigned", assignee_id: "u-carlos" }, { id: "MR-1002" });
    expect(a.json.assignee_id).toBe("u-carlos");
    expect((await call(mrOne, "u-dana", { status: "in_progress" }, { id: "MR-1002" })).status).toBe(403);
    expect((await call(mrOne, "u-carlos", { status: "in_progress" }, { id: "MR-1002" })).json.status).toBe("in_progress");
    expect((await call(mrOne, "u-carlos", { status: "resolved" }, { id: "MR-1002" })).json.error.code).toBe("resolution_required");
    const done = await call(mrOne, "u-carlos", { status: "resolved", cost_cents: 24000, resolution: "Recharged refrigerant" }, { id: "MR-1002" });
    expect(done.json).toMatchObject({ status: "resolved", cost_cents: 24000 });
    expect((await call(mrOne, "u-sam", { status: "closed" }, { id: "MR-1002" })).json.status).toBe("closed");
    expect((await call(mrOne, "u-sam", { status: "cancelled" }, { id: "MR-1002" })).json.error.code).toBe("invalid_transition");
  });

  it("each role sees its own slice of the queue", async () => {
    const list = async (u: string) => (await (await mr.GET(req("GET", "/x", u), ctx({}) as never)).json()).map((m: { id: string }) => m.id);
    expect(await list("u-nina")).toEqual(["MR-1003"]);
    expect(await list("u-olivia")).not.toContain("MR-1003");
    expect((await list("u-carlos")).length).toBe(4);
  });
});

describe("documents", () => {
  it("public, parties and staff visibility, every attempt logged", async () => {
    const ids = Object.fromEntries((await q<{ kind: string; id: string }>("SELECT kind, id FROM documents")).map((d) => [d.kind, d.id]));
    expect(await open(ids.brochure)).toBe(200);
    expect(await open(ids.lease, "u-sam")).toBe(200);
    expect(await open(ids.lease, "u-nina")).toBe(403);
    expect(await open(ids.lease, "u-carlos")).toBe(403);
    expect(await open(ids.lease)).toBe(403);
    expect(await open(ids.inspection, "u-nina")).toBe(403);
    expect(await open(ids.inspection, "u-marcus")).toBe(200);
    expect(await open("not-a-uuid", "u-admin")).toBe(404);
    const log = await q1<{ denied: number }>("SELECT count(*) FILTER (WHERE NOT allowed)::int AS denied FROM document_access_log");
    expect(log!.denied).toBe(4);
  });

  it("uploads are checked for owner, type and size; lists are filtered", async () => {
    expect((await docs.POST(form("u-marcus", { kind: "inspection", visibility: "staff", property_id: "P-1" }), ctx({}) as never)).status).toBe(403);
    expect((await docs.POST(form("u-olivia", { kind: "inspection", visibility: "staff", property_id: "P-1" }, "x", "application/x-sh"), ctx({}) as never)).status).toBe(415);
    expect((await docs.POST(form("u-olivia", { kind: "inspection", visibility: "staff", property_id: "P-1", lease_id: "L-1001" }), ctx({}) as never)).status).toBe(400);
    expect((await docs.POST(form("u-sam", { kind: "brochure", visibility: "public", lease_id: "L-1001" }), ctx({}) as never)).status).toBe(403);
    expect((await docs.POST(form("u-sam", { kind: "id_proof", visibility: "parties", lease_id: "L-1001" }), ctx({}) as never)).status).toBe(201);
    const seen = async (u?: string) => (await (await docs.GET(req("GET", "/api/documents?property_id=P-1", u), ctx({}) as never)).json()).map((d: { kind: string }) => d.kind).sort();
    expect(await seen()).toEqual(["brochure"]);
    expect(await seen("u-sam")).toEqual(["brochure", "id_proof", "lease"]);
    expect(await seen("u-nina")).toEqual(["brochure"]);
  });
});
