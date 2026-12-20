"use client";
import { useState } from "react";
import { Shell } from "@/components/shell";
import { Badge, Dialog, Empty, ErrorBox, Loading, useAction } from "@/components/ui";
import { post, useData } from "@/lib/api";
import { useDemoUser } from "@/lib/session";
import { date, label, money } from "@/lib/format";
import type { Job } from "@/lib/client-types";

const TABS = [["mine", "My jobs"], ["open", "Unassigned"], ["all", "All open"], ["done", "Done"]] as const;

export default function Jobs() {
  const user = useDemoUser();
  const { data, error, loading, reload } = useData<Job[]>("/api/maintenance");
  const facility = user?.role === "facility";
  const [tab, setTab] = useState<(typeof TABS)[number][0]>(facility ? "mine" : "all");
  const [resolving, setResolving] = useState<Job | null>(null);
  const { busy, run } = useAction();
  const roles = ["facility", "owner", "broker", "admin"] as const;
  if (error) return <Shell roles={[...roles]}><ErrorBox text={error} retry={reload} /></Shell>;
  if (loading || !user) return <Shell roles={[...roles]}><Loading /></Shell>;

  const closed = (j: Job) => ["resolved", "closed", "cancelled"].includes(j.status);
  const rows = data!.filter((j) => tab === "mine" ? j.assignee_id === user.id && !closed(j) : tab === "open" ? j.status === "open" : tab === "done" ? closed(j) : !closed(j));
  const act = (j: Job, body: object, msg: string) => run(j.id, () => post(`/api/maintenance/${j.id}`, body), msg).then(reload);

  return (
    <Shell roles={[...roles]}>
      <h1 className="text-2xl sm:text-3xl font-bold">{facility ? "Jobs" : "Repairs"}</h1>
      <p className="text-muted mt-1">Urgent jobs first, then oldest.</p>
      <div className="flex gap-2 mt-5 mb-4 overflow-x-auto" role="tablist">
        {TABS.filter(([k]) => facility || k !== "mine").map(([k, v]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`btn !py-1.5 whitespace-nowrap ${tab === k ? "!bg-teal-soft !border-teal/30 text-teal-deep" : ""}`} onClick={() => setTab(k)}>{v}</button>
        ))}
      </div>
      {!rows.length ? <Empty title="All clear" hint="Nothing in this list right now." /> : (
        <ul className="space-y-3">
          {rows.map((j) => (
            <li key={j.id} className={`card p-4 ${j.priority === "urgent" && !closed(j) ? "border-red-200" : ""}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">{j.title}</p>
                  <p className="text-sm text-muted">{j.property_name}, {j.label} · {label(j.category)} · {j.reporter_name}, {date(j.created_at)}</p>
                </div>
                <div className="flex items-center gap-2">{j.priority !== "normal" && <Badge s={j.priority} />}<Badge s={j.status} /></div>
              </div>
              <p className="text-sm mt-2">{j.description}</p>
              {j.assignee_name && <p className="text-xs text-muted mt-2">Assigned to {j.assignee_name}{j.cost_cents != null ? ` · cost ${money(j.cost_cents, { cents: true })}` : ""}</p>}
              {j.resolution && <p className="text-sm text-teal-deep mt-1">✓ {j.resolution}</p>}
              <div className="flex flex-wrap gap-2 mt-3">
                {j.status === "open" && facility && <button className="btn btn-primary !py-1 text-xs" disabled={!!busy} onClick={() => act(j, { status: "assigned", assignee_id: user.id }, "Job is yours")}>Take job</button>}
                {j.status === "open" && !facility && <button className="btn !py-1 text-xs" disabled={!!busy} onClick={() => act(j, { status: "assigned" }, "Assigned to the least busy technician")}>Auto-assign</button>}
                {j.status === "assigned" && j.assignee_id === user.id && <button className="btn btn-primary !py-1 text-xs" disabled={!!busy} onClick={() => act(j, { status: "in_progress" }, "Job started")}>Start work</button>}
                {j.status === "in_progress" && j.assignee_id === user.id && <button className="btn btn-primary !py-1 text-xs" onClick={() => setResolving(j)}>Mark fixed</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <ResolveDialog job={resolving} onClose={() => setResolving(null)} onDone={() => { setResolving(null); void reload(); }} />
    </Shell>
  );
}

function ResolveDialog({ job, onClose, onDone }: { job: Job | null; onClose: () => void; onDone: () => void }) {
  const [resolution, setResolution] = useState("");
  const [cost, setCost] = useState("");
  const { busy, run } = useAction();
  if (!job) return null;
  return (
    <Dialog title="Mark as fixed" open onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await run("f", () => post(`/api/maintenance/${job.id}`, { status: "resolved", resolution, cost_cents: Math.round(Number(cost) * 100) }), "Job resolved; tenant notified")) onDone(); }}>
        <div><label className="label" htmlFor="wd">Work done</label><textarea id="wd" className="field min-h-20" required minLength={3} value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="Replaced the trap and seal" /></div>
        <div><label className="label" htmlFor="co">Cost ($)</label><input id="co" className="field" inputMode="decimal" required value={cost} onChange={(e) => setCost(e.target.value)} /></div>
        <button className="btn btn-primary w-full" disabled={!!busy}>Save</button>
      </form>
    </Dialog>
  );
}
