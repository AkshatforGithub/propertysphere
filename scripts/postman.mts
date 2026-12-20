// Builds docs/PropertySphere.postman_collection.json from the OpenAPI document.
import fs from "node:fs";
import { openapi } from "../lib/openapi.ts";

type Param = { name: string; in: string; required?: boolean; schema?: { example?: unknown } };
type Op = { summary: string; tags?: readonly string[]; parameters?: readonly Param[]; requestBody?: unknown };
const examples: Record<string, unknown> = {
  "POST /api/listings": { unit_id: "U-S2", title: "Studio with workspace nook", description: "Bright studio" },
  "POST /api/listings/{id}/status": { status: "live" },
  "POST /api/properties": { name: "Eastside Flats", address: "12 Cesar Chavez St", city: "Austin", kind: "apartment", lat: 30.258, lng: -97.725, purchase_price_cents: 95000000, broker_id: "u-priya" },
  "POST /api/properties/{id}/units": { label: "Apt 301", beds: 1, baths: 1, sqft: 650, rent_cents: 155000, deposit_cents: 155000 },
  "POST /api/inquiries": { listing_id: "LST-1003", message: "Is parking included?" },
  "POST /api/inquiries/{id}/reply": { reply: "Yes, the yard is fully fenced." },
  "POST /api/visits": { listing_id: "LST-1003", slot: "{{viewingSlot}}" },
  "POST /api/visits/{id}": { status: "confirmed" },
  "POST /api/applications": { listing_id: "LST-1003", move_in: "{{moveIn}}", months: 12, household: 1, monthly_income_cents: 450000, note: "Quiet, no pets" },
  "POST /api/applications/{id}/decision": { decision: "approve" },
  "POST /api/leases/{id}/sign": { simulate: "ok", occupants: [] },
  "POST /api/leases/{id}/cancel": { reason: "Tenant changed plans" },
  "POST /api/leases/{id}/renew": { months: 12, rent_cents: 236000 },
  "POST /api/leases/{id}/end": { reason: "Moving abroad" },
  "POST /api/leases/{id}/deposit": { deductions: [{ reason: "Carpet cleaning", amount_cents: 25000 }] },
  "POST /api/rent/pay": { schedule_id: 4, amount_cents: 225000, simulate: "ok" },
  "POST /api/maintenance": { unit_id: "U-102", title: "Dishwasher not draining", description: "Water stays in the bottom after a cycle.", category: "appliance", priority: "normal" },
  "POST /api/maintenance/{id}": { status: "resolved", cost_cents: 8500, resolution: "Replaced the trap and seal" },
};
const folders = new Map<string, unknown[]>();
for (const [path, ops] of Object.entries(openapi.paths)) {
  for (const [method, op] of Object.entries(ops as Record<string, Op>)) {
    const tag = op.tags?.[0] ?? "Other";
    const key = `${method.toUpperCase()} ${path}`;
    const params = op.parameters ?? [];
    const header = [{ key: "content-type", value: "application/json" }];
    const u = params.find((p) => p.name === "x-demo-user");
    if (u) header.push({ key: "x-demo-user", value: String(u.schema?.example ?? "u-admin") });
    if (params.some((p) => p.name === "Idempotency-Key")) header.push({ key: "Idempotency-Key", value: "{{$guid}}" });
    const idEx = params.find((p) => p.in === "path")?.schema?.example;
    const raw = path.replace("{id}", String(idEx === "uuid" ? "{{documentId}}" : idEx ?? ""));
    const multipart = key === "POST /api/documents";
    folders.set(tag, [...(folders.get(tag) ?? []), {
      name: op.summary,
      request: {
        method: method.toUpperCase(), header: multipart ? header.filter((h) => h.key !== "content-type") : header,
        url: { raw: `{{baseUrl}}${raw}`, host: ["{{baseUrl}}"], path: raw.split("/").filter(Boolean) },
        ...(multipart ? { body: { mode: "formdata", formdata: [{ key: "kind", value: "inspection", type: "text" }, { key: "visibility", value: "staff", type: "text" }, { key: "property_id", value: "P-1", type: "text" }, { key: "file", type: "file", src: "" }] } } : {}),
        ...(examples[key] ? { body: { mode: "raw", raw: JSON.stringify(examples[key], null, 2) } } : {}),
      },
    }]);
  }
}
const collection = {
  info: { name: "PropertySphere API", schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json", description: openapi.info.description },
  variable: [{ key: "baseUrl", value: "http://localhost:3000" }, { key: "viewingSlot", value: "2027-01-05T17:00:00Z" }, { key: "moveIn", value: "2027-02-01" }, { key: "documentId", value: "" }],
  item: [...folders].map(([name, item]) => ({ name, item })),
};
fs.writeFileSync("docs/PropertySphere.postman_collection.json", JSON.stringify(collection, null, 2) + "\n");
console.log("wrote docs/PropertySphere.postman_collection.json");
