import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { openapi } from "@/lib/openapi";

const routes = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? routes(p) : e.name === "route.ts" ? [p] : [];
  });

describe("openapi", () => {
  it("documents every API route and method", () => {
    for (const file of routes("app/api")) {
      const p = "/" + path.dirname(path.relative("app", file)).replace(/\\/g, "/").replace(/\[(\w+)\]/g, "{$1}");
      const doc = (openapi.paths as Record<string, Record<string, unknown>>)[p];
      expect(doc, p).toBeDefined();
      const src = fs.readFileSync(file, "utf8");
      for (const m of ["GET", "POST"]) if (new RegExp(`export (const|async function) ${m}\\b`).test(src)) expect(doc[m.toLowerCase()], `${m} ${p}`).toBeDefined();
    }
  });
});
