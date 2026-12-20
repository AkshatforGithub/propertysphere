import { z } from "zod";
import { q } from "./db";

/**
 * Location search without PostGIS: a bounding box on an indexed (lat, lng) pair narrows the rows in SQL,
 * then the exact great-circle (haversine) distance filters and sorts them. At city scale the error of a
 * spherical earth (R = 6371 km) is well under 0.5%, which is fine for "how far is this flat".
 */
export const EARTH_KM = 6371;
export const CITY_CENTRES: Record<string, { lat: number; lng: number }> = {
  Austin: { lat: 30.2672, lng: -97.7431 },
  Denver: { lat: 39.7392, lng: -104.9903 },
};

const rad = (d: number) => (d * Math.PI) / 180;

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Smallest lat/lng box that contains every point within radiusKm of the centre. */
export function boundingBox(c: { lat: number; lng: number }, radiusKm: number) {
  const dLat = (radiusKm / EARTH_KM) * (180 / Math.PI);
  const dLng = dLat / Math.max(Math.cos(rad(c.lat)), 0.01);
  return { minLat: c.lat - dLat, maxLat: c.lat + dLat, minLng: c.lng - dLng, maxLng: c.lng + dLng };
}

export const searchSchema = z.object({
  city: z.string().trim().max(60).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  radius_km: z.coerce.number().positive().max(200).default(25),
  beds: z.coerce.number().int().min(0).max(10).optional(),
  min_rent: z.coerce.number().int().min(0).optional(),
  max_rent: z.coerce.number().int().min(0).optional(),
  sort: z.enum(["distance", "price_asc", "price_desc", "newest"]).default("distance"),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).default(0),
}).refine((f) => (f.lat === undefined) === (f.lng === undefined), { message: "lat and lng go together", path: ["lat"] })
  .refine((f) => f.min_rent === undefined || f.max_rent === undefined || f.min_rent <= f.max_rent, { message: "min_rent must not exceed max_rent", path: ["min_rent"] });

export type SearchHit = {
  id: string; title: string; status: string; available_from: string; unit_id: string; label: string; beds: number; baths: number; sqft: number;
  rent_cents: number; deposit_cents: number; property_id: string; property_name: string; address: string; city: string; kind: string; lat: number; lng: number;
  distance_km: number | null; created_at: string;
};

/** Public search over live listings. Rent filters are in whole dollars, as a person types them. */
export async function searchListings(raw: Record<string, string>) {
  const f = searchSchema.parse(raw);
  const centre = f.lat !== undefined && f.lng !== undefined ? { lat: f.lat, lng: f.lng } : f.city ? CITY_CENTRES[cap(f.city)] : undefined;
  const box = centre ? boundingBox(centre, f.radius_km) : null;
  const rows = await q<SearchHit>(
    `SELECT l.id, l.title, l.status, l.available_from, l.created_at, u.id AS unit_id, u.label, u.beds, u.baths, u.sqft, u.rent_cents, u.deposit_cents,
            p.id AS property_id, p.name AS property_name, p.address, p.city, p.kind, p.lat, p.lng
     FROM listings l JOIN units u ON u.id = l.unit_id JOIN properties p ON p.id = u.property_id
     WHERE l.status = 'live'
       AND ($1::float8 IS NULL OR p.lat BETWEEN $1 AND $2) AND ($3::float8 IS NULL OR p.lng BETWEEN $3 AND $4)
       AND ($5::text IS NULL OR lower(p.city) = lower($5))
       AND ($6::int IS NULL OR u.beds >= $6)
       AND ($7::int IS NULL OR u.rent_cents >= $7 * 100) AND ($8::int IS NULL OR u.rent_cents <= $8 * 100)`,
    [box?.minLat ?? null, box?.maxLat ?? null, box?.minLng ?? null, box?.maxLng ?? null,
     centre ? null : f.city ?? null, f.beds ?? null, f.min_rent ?? null, f.max_rent ?? null]);
  let hits = rows.map((r) => ({ ...r, distance_km: centre ? round1(haversineKm(centre, r)) : null }));
  if (centre) hits = hits.filter((h) => (h.distance_km ?? 0) <= f.radius_km);
  const sorters: Record<typeof f.sort, (a: SearchHit, b: SearchHit) => number> = {
    distance: (a, b) => (a.distance_km ?? 0) - (b.distance_km ?? 0) || a.rent_cents - b.rent_cents,
    price_asc: (a, b) => a.rent_cents - b.rent_cents,
    price_desc: (a, b) => b.rent_cents - a.rent_cents,
    newest: (a, b) => String(b.created_at).localeCompare(String(a.created_at)),
  };
  hits.sort(sorters[f.sort]);
  return { data: hits.slice(f.offset, f.offset + f.limit), total: hits.length, limit: f.limit, offset: f.offset, centre: centre ?? null };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
const round1 = (n: number) => Math.round(n * 10) / 10;

export function median(xs: number[]) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

/** Area analytics for a city or a radius: supply, median asking rent and rent per sq ft, by bedroom count. */
export async function areaStats(raw: Record<string, string>) {
  const { data: all, centre } = await searchListings({ ...raw, limit: "50", offset: "0" });
  const byBeds = new Map<number, number[]>();
  for (const h of all) byBeds.set(h.beds, [...(byBeds.get(h.beds) ?? []), h.rent_cents]);
  return {
    centre,
    live_listings: all.length,
    median_rent_cents: median(all.map((h) => h.rent_cents)),
    median_rent_per_sqft_cents: median(all.map((h) => Math.round(h.rent_cents / h.sqft))),
    by_beds: [...byBeds].sort((a, b) => a[0] - b[0]).map(([beds, rents]) => ({ beds, listings: rents.length, median_rent_cents: median(rents) })),
    note: "Asking rents of live listings only; distances are haversine on a spherical earth.",
  };
}
