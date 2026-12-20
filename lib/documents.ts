import { z } from "zod";
import { audit, pool, q, q1 } from "./db";
import { ApiError, badRequest, forbidden, notFound } from "./http";
import { docAccess, leaseFor, propertyFor, type DocRow } from "./access";
import type { User } from "./auth";

/** Object storage stand-in: files live in a bytea column; every download attempt is written to the access log. */
const MAX_BYTES = 2 * 1024 * 1024;
const TYPES = ["application/pdf", "image/png", "image/jpeg", "text/plain"];

const DOC_SQL = `SELECT d.id, d.property_id, d.lease_id, d.visibility, d.name, d.kind, d.mime, d.size, d.created_at,
  COALESCE(p.owner_id, lp.owner_id) AS owner_id, COALESCE(p.broker_id, lp.broker_id) AS broker_id, l.tenant_id
  FROM documents d LEFT JOIN properties p ON p.id = d.property_id
  LEFT JOIN leases l ON l.id = d.lease_id LEFT JOIN units un ON un.id = l.unit_id LEFT JOIN properties lp ON lp.id = un.property_id`;

const meta = z.object({
  kind: z.enum(["brochure", "lease", "inspection", "invoice", "id_proof", "other"]),
  visibility: z.enum(["public", "parties", "staff"]),
  property_id: z.string().optional(),
  lease_id: z.string().optional(),
}).refine((m) => !!m.property_id !== !!m.lease_id, { message: "Attach to exactly one of property_id or lease_id", path: ["property_id"] });

export async function upload(u: User, form: FormData) {
  const m = meta.parse(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string")));
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) throw badRequest("Attach a file");
  if (file.size > MAX_BYTES) throw new ApiError(413, "file_too_large", "Files may be at most 2 MB");
  if (!TYPES.includes(file.type)) throw new ApiError(415, "unsupported_type", "Upload a PDF, PNG, JPEG or text file");
  let propertyId = m.property_id ?? null;
  if (m.lease_id) {
    const l = await leaseFor(u, m.lease_id);
    if (u.role === "tenant" && (m.kind !== "id_proof" || m.visibility !== "parties")) throw forbidden("Tenants may upload ID proof visible to the lease parties");
    propertyId = l.property_id;
  } else {
    await propertyFor(u, m.property_id!);
  }
  const buf = Buffer.from(await file.arrayBuffer());
  const row = await q1<{ id: string }>(
    `INSERT INTO documents (property_id, lease_id, name, kind, visibility, mime, size, content, uploaded_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, name, kind, visibility, size, created_at`,
    [m.lease_id ? null : propertyId, m.lease_id ?? null, file.name.slice(0, 120), m.kind, m.visibility, file.type, buf.length, buf, u.id]);
  await audit(pool, "document", row!.id, "uploaded", u.id, { kind: m.kind, visibility: m.visibility });
  return row;
}

/** Documents the caller may open, for a property or a lease (filtered by the same rule as downloads). */
export async function listDocuments(u: User | null, f: { property_id?: string; lease_id?: string }) {
  const rows = await q<DocRow & { name: string }>(`${DOC_SQL} WHERE ($1::text IS NULL OR d.property_id = $1 OR lp.id = $1) AND ($2::text IS NULL OR d.lease_id = $2) ORDER BY d.created_at`,
    [f.property_id ?? null, f.lease_id ?? null]);
  return rows.filter((d) => docAccess(u, d).allowed).map(({ owner_id: _o, broker_id: _b, tenant_id: _t, ...d }) => { void _o; void _b; void _t; return d; });
}

export async function download(u: User | null, id: string) {
  if (!z.uuid().safeParse(id).success) throw notFound("Document");
  const d = await q1<DocRow & { name: string; mime: string }>(`${DOC_SQL} WHERE d.id = $1`, [id]);
  if (!d) throw notFound("Document");
  const access = docAccess(u, d);
  await pool.query("INSERT INTO document_access_log (document_id, user_id, allowed, reason) VALUES ($1,$2,$3,$4)", [id, u?.id ?? null, access.allowed, access.reason]);
  if (!access.allowed) throw forbidden("You do not have access to this document");
  const { content } = (await q1<{ content: Buffer }>("SELECT content FROM documents WHERE id = $1", [id]))!;
  return new Response(new Uint8Array(content), {
    headers: { "content-type": d.mime, "content-disposition": `inline; filename="${d.name.replace(/"/g, "")}"`, "cache-control": "private, no-store" },
  });
}
