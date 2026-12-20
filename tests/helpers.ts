import fs from "node:fs";
import { pool } from "@/lib/db";

export async function resetDb() {
  for (const f of ["db/schema.sql", "db/seed.sql"]) await pool.query(fs.readFileSync(f, "utf8"));
}

/** Builds a Request for calling route handlers directly. */
export function req(method: string, path: string, user?: string, body?: unknown, headers: Record<string, string> = {}) {
  const h: Record<string, string> = { "content-type": "application/json", ...headers };
  if (user) h["x-demo-user"] = user;
  return new Request(`http://test${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
}
export const ctx = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) });

export function upload(path: string, user: string, docType: string, content = "scan", type = "text/plain", name = "scan.txt") {
  const fd = new FormData();
  fd.set("doc_type", docType);
  fd.set("file", new File([content], name, { type }));
  return new Request(`http://test${path}`, { method: "POST", headers: { "x-demo-user": user }, body: fd });
}

type Mod = { POST: (r: Request, c: never) => Promise<Response> };
export async function call(mod: Mod, user: string | undefined, b: unknown, params: Record<string, string> = {}, headers: Record<string, string> = {}) {
  const res = await mod.POST(req("POST", "/x", user, b, headers), ctx(params) as never);
  return { status: res.status, json: await res.json() };
}
