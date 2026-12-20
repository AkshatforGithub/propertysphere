"use client";
import { useState } from "react";
import { Shell } from "@/components/shell";
import { ListingCard } from "@/components/listing-card";
import { Empty, ErrorBox, Loading } from "@/components/ui";
import { useData } from "@/lib/api";
import type { Hit } from "@/lib/client-types";
import { money } from "@/lib/format";

type Result = { data: Hit[]; total: number };
type Area = { live_listings: number; median_rent_cents: number; median_rent_per_sqft_cents: number };
const initial = { city: "", radius_km: "15", beds: "", max_rent: "", sort: "distance" };

export default function Search() {
  const [form, setForm] = useState(initial);
  const [query, setQuery] = useState(initial);
  const qs = new URLSearchParams(Object.entries(query).filter(([k, v]) => v && !(k === "radius_km" && !query.city))).toString();
  const { data, error, loading, reload } = useData<Result>(`/api/listings?${qs}`);
  const area = useData<Area>(query.city ? `/api/area-stats?city=${query.city}&radius_km=${query.radius_km}` : null);
  const set = (k: keyof typeof initial) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <Shell>
      <div className="rounded-3xl bg-teal-soft px-5 py-8 sm:px-8 sm:py-10">
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight max-w-xl">Find a place to call home.</h1>
        <p className="text-muted mt-2">Search homes for rent in Austin and Denver.</p>
        <form className="mt-6 grid grid-cols-2 sm:grid-cols-[1.4fr_1fr_1fr_1fr_auto] gap-3 items-end" onSubmit={(e) => { e.preventDefault(); setQuery(form); }}>
          <div className="col-span-2 sm:col-span-1">
            <label className="label" htmlFor="city">City</label>
            <select id="city" className="field" value={form.city} onChange={set("city")}>
              <option value="">Anywhere</option><option>Austin</option><option>Denver</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="radius">Within</label>
            <select id="radius" className="field" value={form.radius_km} onChange={set("radius_km")} disabled={!form.city}>
              {["3", "5", "10", "15", "25"].map((r) => <option key={r} value={r}>{r} km of centre</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="beds">Bedrooms</label>
            <select id="beds" className="field" value={form.beds} onChange={set("beds")}>
              <option value="">Any</option><option value="0">Studio+</option><option value="1">1+</option><option value="2">2+</option><option value="3">3+</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="max">Max rent ($)</label>
            <input id="max" className="field" inputMode="numeric" placeholder="No limit" value={form.max_rent} onChange={(e) => setForm({ ...form, max_rent: e.target.value.replace(/\D/g, "") })} />
          </div>
          <button className="btn btn-primary h-[42px] col-span-2 sm:col-span-1 px-6">Search</button>
        </form>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mt-8 mb-4">
        <p className="text-sm text-muted" aria-live="polite">
          {data ? `${data.total} ${data.total === 1 ? "home" : "homes"} available` : " "}
          {area.data && query.city && ` · median ${money(area.data.median_rent_cents)}/mo · ${money(area.data.median_rent_per_sqft_cents, { cents: true })} per sq ft`}
        </p>
        <label className="text-sm flex items-center gap-2">
          <span className="text-muted">Sort</span>
          <select className="field !w-auto !py-1.5" value={query.sort} onChange={(e) => { setForm({ ...form, sort: e.target.value }); setQuery({ ...query, sort: e.target.value }); }}>
            <option value="distance">{query.city ? "Closest" : "Best match"}</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option><option value="newest">Newest</option>
          </select>
        </label>
      </div>

      {error ? <ErrorBox text={error} retry={reload} /> : loading ? <Loading text="Finding homes" /> : !data?.data.length ? (
        <Empty title="No homes match" hint="Try a bigger radius, fewer bedrooms or a higher budget." />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">{data.data.map((h) => <ListingCard key={h.id} h={h} />)}</div>
      )}
    </Shell>
  );
}
