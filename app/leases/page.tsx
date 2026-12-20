"use client";
import Link from "next/link";
import { useState } from "react";
import { Shell } from "@/components/shell";
import { Badge, Empty, ErrorBox, Loading } from "@/components/ui";
import { useData } from "@/lib/api";
import { date, money } from "@/lib/format";
import type { LeaseSummary } from "@/lib/client-types";

const FILTERS = [["live", "Current"], ["pending_signature", "Awaiting signature"], ["ended", "Past"], ["all", "All"]] as const;

export default function Leases() {
  const { data, error, loading, reload } = useData<LeaseSummary[]>("/api/leases");
  const [f, setF] = useState<(typeof FILTERS)[number][0]>("live");
  const rows = (data ?? []).filter((l) => f === "all" || (f === "live" ? l.status === "active" : f === "ended" ? ["ended", "cancelled"].includes(l.status) : l.status === f));
  return (
    <Shell roles={["owner", "broker", "admin"]}>
      <h1 className="text-2xl font-bold">Leases</h1>
      <div className="flex gap-2 mt-4 mb-4 overflow-x-auto" role="tablist">
        {FILTERS.map(([k, v]) => <button key={k} role="tab" aria-selected={f === k} className={`btn !py-1.5 whitespace-nowrap ${f === k ? "!bg-teal-soft !border-teal/30 text-teal-deep" : ""}`} onClick={() => setF(k)}>{v}</button>)}
      </div>
      {error ? <ErrorBox text={error} retry={reload} /> : loading ? <Loading /> : !rows.length ? <Empty title="Nothing here" /> : (
        <ul className="card divide-y divide-line">
          {rows.map((l) => (
            <li key={l.id}>
              <Link href={`/leases/${l.id}`} className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-paper">
                <div className="min-w-0">
                  <p className="font-semibold">{l.tenant_name} <span className="text-muted font-normal">· {l.property_name}, {l.label}</span></p>
                  <p className="text-sm text-muted">{l.id} · {date(l.start_date)} – {date(l.end_date)} · {money(l.rent_cents)}/mo{l.renewed_from ? ` · renews ${l.renewed_from}` : ""}</p>
                </div>
                <div className="flex items-center gap-2">{l.overdue_cents > 0 && <Badge s="overdue">{money(l.overdue_cents)} overdue</Badge>}<Badge s={l.status} /></div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}
