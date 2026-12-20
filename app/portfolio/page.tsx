"use client";
import Link from "next/link";
import { Shell } from "@/components/shell";
import { ErrorBox, Loading, Stat, Tile } from "@/components/ui";
import { useData } from "@/lib/api";
import { money } from "@/lib/format";
import type { Portfolio as P, PropertyRow } from "@/lib/client-types";

export default function Portfolio() {
  const a = useData<P>("/api/analytics");
  const props = useData<PropertyRow[]>("/api/properties");
  if (a.error || props.error) return <Shell roles={["owner", "broker", "admin"]}><ErrorBox text={(a.error ?? props.error)!} retry={() => { void a.reload(); void props.reload(); }} /></Shell>;
  if (a.loading || props.loading) return <Shell roles={["owner", "broker", "admin"]}><Loading /></Shell>;
  const t = a.data!.totals;
  const byId = new Map(a.data!.properties.map((p) => [p.id, p]));
  return (
    <Shell roles={["owner", "broker", "admin"]}>
      <h1 className="text-2xl sm:text-3xl font-bold">Portfolio</h1>
      <p className="text-muted mt-1">{t.properties} properties · {t.units} units</p>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-6">
        <Stat k="Occupancy" v={`${t.occupancy_pct}%`} hint={`${t.occupied} of ${t.units} units let`} />
        <Stat k="Annual rent roll" v={money(t.rent_roll_cents)} hint={`Gross yield ${t.gross_yield_pct}%`} />
        <Stat k="Arrears" v={<span className={t.arrears_total_cents ? "text-bad" : ""}>{money(t.arrears_total_cents)}</span>} hint="Unpaid rent past due" />
        <Stat k="Estimated value" v={money(t.valuation_cents)} hint={`Net yield ${t.net_yield_pct}%`} />
      </div>
      <div className="grid sm:grid-cols-2 gap-4 mt-8">
        {props.data!.map((p) => {
          const k = byId.get(p.id);
          return (
            <Link key={p.id} href={`/properties/${p.id}`} className="card overflow-hidden flex hover:shadow-md transition">
              <Tile seed={p.id} text={p.city.slice(0, 1)} className="w-24 shrink-0" />
              <div className="p-4 flex-1 min-w-0">
                <p className="font-bold">{p.name}</p>
                <p className="text-sm text-muted truncate">{p.address}, {p.city}</p>
                <div className="mt-3 h-2 rounded-full bg-stone-100 overflow-hidden" aria-label={`${k?.occupancy_pct ?? 0}% occupied`}><div className="h-full bg-teal" style={{ width: `${k?.occupancy_pct ?? 0}%` }} /></div>
                <p className="text-xs text-muted mt-1.5">{p.occupied}/{p.units} let · gross {k?.gross_yield_pct}% · repairs {money(k?.maintenance_12m_cents)}/yr{k?.arrears_total_cents ? ` · ${money(k.arrears_total_cents)} overdue` : ""}</p>
              </div>
            </Link>
          );
        })}
      </div>
      <details className="mt-8 text-sm text-muted">
        <summary className="cursor-pointer font-semibold">How these numbers are worked out</summary>
        <ul className="list-disc pl-5 mt-2 space-y-1">
          <li>Occupancy counts units with a signed, active lease covering today. Reserved homes count as vacant.</li>
          <li>Rent roll is the monthly rent of active leases × 12. Gross yield is rent roll ÷ purchase price.</li>
          <li>Net operating income is rent roll less {a.data!.assumptions.operating_cost_ratio * 100}% running costs, less repair spend over the last 12 months.</li>
          <li>Estimated value is net operating income ÷ a city cap rate ({Object.entries(a.data!.assumptions.cap_rates).map(([c, r]) => `${c} ${(r * 100).toFixed(2)}%`).join(", ")}). An indicator, not an appraisal.</li>
        </ul>
      </details>
    </Shell>
  );
}
