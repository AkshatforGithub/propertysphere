"use client";
import Link from "next/link";
import { useState } from "react";
import { Shell } from "@/components/shell";
import { Badge, Dialog, Empty, ErrorBox, Loading, Section, useAction } from "@/components/ui";
import { PayDialog, Progress, SignDialog } from "@/components/lease-actions";
import { post, useData } from "@/lib/api";
import { useDemoUser } from "@/lib/session";
import { date, label, money, when } from "@/lib/format";
import type { Application, Job, LeaseSummary, Visit } from "@/lib/client-types";

export default function Home() {
  const user = useDemoUser();
  const leases = useData<LeaseSummary[]>("/api/leases");
  const apps = useData<Application[]>("/api/applications");
  const jobs = useData<Job[]>("/api/maintenance");
  const visits = useData<Visit[]>("/api/visits");
  const [sign, setSign] = useState<LeaseSummary | null>(null);
  const [pay, setPay] = useState(false);
  const [report, setReport] = useState(false);
  const { run } = useAction();
  const reloadAll = () => Promise.all([leases.reload(), apps.reload(), jobs.reload(), visits.reload()]);

  if (leases.error) return <Shell roles={["tenant"]}><ErrorBox text={leases.error} retry={leases.reload} /></Shell>;
  if (leases.loading || apps.loading) return <Shell roles={["tenant"]}><Loading /></Shell>;

  const today = new Date().toISOString().slice(0, 10);
  const active = leases.data!.find((l) => l.status === "active" && l.end_date > today);
  const pending = leases.data!.filter((l) => l.status === "pending_signature");
  const openApps = apps.data!.filter((a) => a.status !== "withdrawn" && !(a.status === "approved" && a.lease_status === "active"));
  const upcoming = (visits.data ?? []).filter((v) => ["requested", "confirmed"].includes(v.status));

  return (
    <Shell roles={["tenant"]}>
      <h1 className="text-2xl sm:text-3xl font-bold">Hi {user?.name.split(" ")[0]}</h1>
      <p className="text-muted mt-1">{active ? "Here's everything about your home." : "Here's where your home search stands."}</p>

      <div className="mt-6 space-y-8">
        {pending.map((l) => (
          <div key={l.id} className="card p-5 border-teal/40 bg-teal-soft/40">
            <p className="text-xs font-bold uppercase tracking-wide text-teal-deep">{l.renewed_from ? "Renewal offer" : "One step left"}</p>
            <h2 className="text-xl font-bold mt-1">{l.property_name}, {l.label}</h2>
            <p className="text-sm text-muted mt-1">{date(l.start_date)} – {date(l.end_date)} · {money(l.rent_cents)}/month</p>
            {!l.renewed_from && <div className="mt-4"><Progress step={2} /></div>}
            <p className="text-sm mt-4">{l.renewed_from ? "Your landlord offered to renew. Sign to keep your home." : "Your application was approved and the home is reserved for you. Sign the lease and pay the deposit to confirm it."}</p>
            <button className="btn btn-primary mt-4" onClick={() => setSign(l)}>{l.renewed_from ? "Review and sign" : "Sign lease and pay deposit"}</button>
          </div>
        ))}

        {active ? (
          <div className="grid md:grid-cols-[1.3fr_1fr] gap-4">
            <div className="card p-5">
              <div className="flex items-start justify-between gap-3">
                <div><p className="text-xs font-bold uppercase tracking-wide text-muted">Your home</p><h2 className="text-xl font-bold mt-1">{active.property_name}, {active.label}</h2><p className="text-sm text-muted">{active.city}</p></div>
                <Badge s="active" />
              </div>
              <dl className="grid grid-cols-2 gap-3 mt-4 text-sm">
                <div><dt className="text-muted">Lease</dt><dd className="font-semibold">{date(active.start_date)} – {date(active.end_date)}</dd></div>
                <div><dt className="text-muted">Rent</dt><dd className="font-semibold">{money(active.rent_cents)}/month</dd></div>
                <div><dt className="text-muted">Deposit</dt><dd className="font-semibold">{money(active.deposit_cents)} <Badge s={active.deposit_status ?? "held"} /></dd></div>
                <div><dt className="text-muted">Lease number</dt><dd className="font-semibold">{active.id}</dd></div>
              </dl>
              <Link href={`/leases/${active.id}`} className="btn mt-4">Lease, payments and documents</Link>
            </div>
            <div className={`card p-5 ${active.next_due?.status === "overdue" ? "border-red-200 bg-red-50/40" : ""}`}>
              <p className="text-xs font-bold uppercase tracking-wide text-muted">Next payment</p>
              {active.next_due ? (
                <>
                  <p className="text-3xl font-bold mt-2">{money(active.next_due.amount_cents, { cents: true })}</p>
                  <p className={`text-sm mt-1 ${active.next_due.status === "overdue" ? "text-bad font-semibold" : "text-muted"}`}>
                    {active.next_due.status === "overdue" ? `Overdue since ${date(active.next_due.due_date)}` : `Due ${date(active.next_due.due_date)}`}
                  </p>
                  <button className="btn btn-primary w-full mt-4" onClick={() => setPay(true)}>Pay now</button>
                </>
              ) : <p className="mt-2 text-sm">All rent is paid. 🎉</p>}
            </div>
          </div>
        ) : !pending.length && !openApps.length && (
          <Empty title="No home yet" hint="Browse homes, book a viewing and apply when you find one you like." />
        )}

        {!!openApps.length && (
          <Section title="Applications">
            <div className="space-y-3">
              {openApps.map((a) => (
                <div key={a.id} className="card p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link href={`/listings/${a.listing_id}`} className="font-semibold hover:text-teal">{a.title}</Link>
                    <span className="text-sm text-muted">Move in {date(a.move_in)} · {a.months} months</span>
                  </div>
                  <Progress step={a.lease_status === "active" ? 3 : a.status === "approved" ? 2 : 1} rejected={a.status === "rejected"} />
                  {a.status === "rejected" && a.reason && <p className="text-sm text-muted">{a.reason}</p>}
                  {a.status === "submitted" && (
                    <button className="btn btn-danger !py-1 text-xs" onClick={() => run("w", () => post(`/api/applications/${a.id}/withdraw`), "Application withdrawn").then(reloadAll)}>Withdraw</button>
                  )}
                </div>
              ))}
            </div>
          </Section>
        )}

        {!!upcoming.length && (
          <Section title="Viewings">
            <ul className="card divide-y divide-line">
              {upcoming.map((v) => (
                <li key={v.id} className="p-4 flex flex-wrap items-center justify-between gap-2">
                  <div><Link href={`/listings/${v.listing_id}`} className="font-semibold hover:text-teal">{v.title}</Link><p className="text-sm text-muted">{when(v.slot)}</p></div>
                  <div className="flex items-center gap-2"><Badge s={v.status} />
                    <button className="btn !py-1 text-xs" onClick={() => run("c", () => post(`/api/visits/${v.id}`, { status: "cancelled" }), "Viewing cancelled").then(reloadAll)}>Cancel</button>
                  </div>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {active && (
          <Section title="Repairs" action={<button className="btn btn-primary" onClick={() => setReport(true)}>Report an issue</button>}>
            {jobs.loading ? <Loading /> : !jobs.data?.length ? <Empty title="No repair requests" hint="If something breaks, report it here." /> : (
              <ul className="card divide-y divide-line">
                {jobs.data.map((j) => (
                  <li key={j.id} className="p-4 flex flex-wrap items-center justify-between gap-2">
                    <div><p className="font-semibold">{j.title}</p><p className="text-sm text-muted">{label(j.category)} · reported {date(j.created_at)}{j.assignee_name ? ` · ${j.assignee_name}` : ""}</p>
                      {j.resolution && <p className="text-sm text-teal-deep mt-1">✓ {j.resolution}</p>}</div>
                    <div className="flex items-center gap-2">
                      {j.priority === "urgent" && <Badge s="urgent" />}<Badge s={j.status} />
                      {j.status === "resolved" && <button className="btn !py-1 text-xs" onClick={() => run("cl", () => post(`/api/maintenance/${j.id}`, { status: "closed" }), "Thanks! Request closed").then(jobs.reload)}>Confirm fixed</button>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        )}
      </div>

      {sign && <SignDialog lease={sign} open onClose={() => setSign(null)} onDone={() => { setSign(null); void reloadAll(); }} />}
      <PayDialog period={active?.next_due ?? null} open={pay} onClose={() => setPay(false)} onDone={() => { setPay(false); void leases.reload(); }} />
      {active && <ReportDialog unitId={active.unit_id} open={report} onClose={() => setReport(false)} onDone={() => { setReport(false); void jobs.reload(); }} />}
    </Shell>
  );
}

function ReportDialog({ unitId, open, onClose, onDone }: { unitId: string; open: boolean; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ title: "", description: "", category: "plumbing", priority: "normal" });
  const { busy, run } = useAction();
  return (
    <Dialog title="Report an issue" open={open} onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await run("r", () => post("/api/maintenance", { unit_id: unitId, ...f }), f.priority === "urgent" ? "Reported. A technician has been assigned." : "Issue reported")) { setF({ ...f, title: "", description: "" }); onDone(); } }}>
        <div><label className="label" htmlFor="t">What&apos;s wrong?</label><input id="t" className="field" required minLength={4} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Dishwasher won't drain" /></div>
        <div><label className="label" htmlFor="d">Details</label><textarea id="d" className="field min-h-24" required minLength={10} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label" htmlFor="c">Type</label><select id="c" className="field" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
            {["plumbing", "electrical", "heating_cooling", "appliance", "structural", "other"].map((c) => <option key={c} value={c}>{label(c)}</option>)}</select></div>
          <div><label className="label" htmlFor="p">How urgent?</label><select id="p" className="field" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>
            <option value="low">Can wait</option><option value="normal">Soon</option><option value="urgent">Urgent (no heat, water, power)</option></select></div>
        </div>
        <button className="btn btn-primary w-full" disabled={!!busy}>{busy ? "Sending…" : "Send report"}</button>
      </form>
    </Dialog>
  );
}
