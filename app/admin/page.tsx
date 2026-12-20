"use client";
import { useState } from "react";
import { Shell } from "@/components/shell";
import { Badge, ErrorBox, Loading, Section, Stat, useAction } from "@/components/ui";
import { post, useData } from "@/lib/api";
import { money, when } from "@/lib/format";
import type { Portfolio } from "@/lib/client-types";

type Finding = { check: string; title: string; severity: string; hint: string; items: Record<string, unknown>[] };
type Audit = { data: { id: number; entity: string; entity_id: string; action: string; actor_name: string | null; at: string }[]; total: number; limit: number; offset: number };
const SEV: Record<string, string> = { high: "bad", medium: "warn", low: "grey" };

export default function Admin() {
  const a = useData<Portfolio>("/api/analytics");
  const checks = useData<Finding[]>("/api/integrity");
  const [offset, setOffset] = useState(0);
  const audit = useData<Audit>(`/api/audit?limit=15&offset=${offset}`);
  const { busy, run } = useAction();
  const [open, setOpen] = useState<string | null>(null);
  if (a.error || checks.error) return <Shell roles={["admin"]} wide><ErrorBox text={(a.error ?? checks.error)!} /></Shell>;
  if (a.loading || checks.loading) return <Shell roles={["admin"]} wide><Loading /></Shell>;
  const t = a.data!.totals;
  const issues = checks.data!.filter((f) => f.items.length && f.severity !== "low").length;

  return (
    <Shell roles={["admin"]} wide>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl sm:text-3xl font-bold">Overview</h1><p className="text-muted mt-1">All properties, health checks and the audit trail.</p></div>
        <div className="flex gap-2">
          <button className="btn" disabled={!!busy} onClick={() => run("o", async () => { const r = await post<{ marked_overdue: number }>("/api/rent/mark-overdue"); return r; }, "Overdue rent marked and tenants reminded").then(() => { void a.reload(); void checks.reload(); })}>Mark overdue rent</button>
          <a className="btn" href="/api/openapi" target="_blank" rel="noreferrer">API spec ↗</a>
        </div>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-6">
        <Stat k="Occupancy" v={`${t.occupancy_pct}%`} hint={`${t.occupied}/${t.units} units across ${t.properties} properties`} />
        <Stat k="Rent roll" v={money(t.rent_roll_cents)} hint={`Gross ${t.gross_yield_pct}% · net ${t.net_yield_pct}%`} />
        <Stat k="Repairs (12 mo)" v={money(t.maintenance_12m_cents)} />
        <Stat k="Open issues" v={<span className={issues ? "text-bad" : "text-good"}>{issues}</span>} hint="High and medium checks with findings" />
      </div>

      <div className="grid lg:grid-cols-[1fr_1fr] gap-6 mt-8">
        <Section title="Arrears by age">
          <div className="card p-4 space-y-2">
            {Object.entries(t.arrears_cents).map(([k, v]) => {
              const max = Math.max(...Object.values(t.arrears_cents), 1);
              return (
                <div key={k} className="grid grid-cols-[84px_1fr_90px] items-center gap-3 text-sm">
                  <span className="text-muted whitespace-nowrap">{k} days</span>
                  <div className="h-3 rounded-full bg-stone-100 overflow-hidden"><div className="h-full bg-bad/70" style={{ width: `${(v / max) * 100}%` }} /></div>
                  <span className="text-right tabular-nums font-semibold">{money(v)}</span>
                </div>
              );
            })}
          </div>
          <div className="card overflow-x-auto mt-3">
            <table className="w-full text-sm">
              <thead className="text-left text-muted"><tr><th className="p-3 font-semibold">Property</th><th className="p-3 font-semibold text-right">Occ.</th><th className="p-3 font-semibold text-right">Gross</th><th className="p-3 font-semibold text-right">Value</th></tr></thead>
              <tbody className="divide-y divide-line">
                {a.data!.properties.map((p) => (
                  <tr key={p.id}><td className="p-3">{p.name}<span className="block text-xs text-muted">{p.city}</span></td><td className="p-3 text-right">{p.occupancy_pct}%</td><td className="p-3 text-right">{p.gross_yield_pct}%</td><td className="p-3 text-right tabular-nums">{money(p.valuation_cents)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section title="Health checks" action={<button className="btn !py-1 text-xs" onClick={() => checks.reload()}>Re-run</button>}>
          <ul className="space-y-2">
            {checks.data!.map((f) => (
              <li key={f.check} className="card">
                <button className="w-full p-3 flex items-center justify-between gap-3 text-left" onClick={() => setOpen(open === f.check ? null : f.check)} aria-expanded={open === f.check}>
                  <span className="min-w-0"><span className="font-semibold text-sm block">{f.title}</span><span className="text-xs text-muted">{f.hint}</span></span>
                  {f.items.length ? <Badge s={SEV[f.severity] === "bad" ? "overdue" : SEV[f.severity] === "warn" ? "due" : "closed"}>{f.items.length} found</Badge> : <Badge s="paid">OK</Badge>}
                </button>
                {open === f.check && !!f.items.length && (
                  <pre className="text-xs bg-paper border-t border-line p-3 overflow-x-auto max-h-56">{JSON.stringify(f.items, null, 2)}</pre>
                )}
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <Section title="Audit trail">
        <div className="card overflow-x-auto mt-1">
          {audit.loading ? <Loading /> : (
            <table className="w-full text-sm">
              <thead className="text-left text-muted"><tr><th className="p-3 font-semibold">When</th><th className="p-3 font-semibold">Record</th><th className="p-3 font-semibold">Action</th><th className="p-3 font-semibold">By</th></tr></thead>
              <tbody className="divide-y divide-line">
                {audit.data?.data.map((r) => <tr key={r.id}><td className="p-3 whitespace-nowrap">{when(r.at)}</td><td className="p-3">{r.entity} {r.entity_id}</td><td className="p-3">{r.action}</td><td className="p-3">{r.actor_name ?? "system"}</td></tr>)}
              </tbody>
            </table>
          )}
        </div>
        {audit.data && (
          <div className="flex items-center justify-between text-sm mt-2">
            <span className="text-muted">{audit.data.total} entries</span>
            <div className="flex gap-2">
              <button className="btn !py-1" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 15))}>Newer</button>
              <button className="btn !py-1" disabled={offset + 15 >= audit.data.total} onClick={() => setOffset(offset + 15)}>Older</button>
            </div>
          </div>
        )}
      </Section>
    </Shell>
  );
}
