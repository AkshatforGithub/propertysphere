"use client";
import Link from "next/link";
import { useState } from "react";
import { Shell } from "@/components/shell";
import { Badge, Dialog, ErrorBox, Loading, useAction } from "@/components/ui";
import { post, useData } from "@/lib/api";
import { date, money, when } from "@/lib/format";
import type { Application, Inquiry, LeaseSummary, Visit } from "@/lib/client-types";

function Column({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <section className="bg-paper rounded-2xl p-3 min-w-0">
      <h2 className="font-bold text-sm px-1 mb-3 flex items-center justify-between">{title}<span className="text-xs font-semibold text-muted bg-white rounded-full px-2 py-0.5 border border-line">{count}</span></h2>
      <div className="space-y-2">{count ? children : <p className="text-sm text-muted px-1 pb-2">Nothing waiting.</p>}</div>
    </section>
  );
}

export default function Pipeline() {
  const inq = useData<Inquiry[]>("/api/inquiries");
  const vis = useData<Visit[]>("/api/visits");
  const apps = useData<Application[]>("/api/applications");
  const leases = useData<LeaseSummary[]>("/api/leases");
  const [replyTo, setReplyTo] = useState<Inquiry | null>(null);
  const [rejecting, setRejecting] = useState<Application | null>(null);
  const { busy, run } = useAction();
  const reload = () => Promise.all([inq.reload(), vis.reload(), apps.reload(), leases.reload()]);
  const err = inq.error ?? vis.error ?? apps.error ?? leases.error;
  const roles = ["owner", "broker", "admin"] as const;
  if (err) return <Shell roles={[...roles]} wide><ErrorBox text={err} retry={reload} /></Shell>;
  if (inq.loading || vis.loading || apps.loading || leases.loading) return <Shell roles={[...roles]} wide><Loading /></Shell>;

  const questions = inq.data!.filter((i) => i.status === "open");
  const viewings = vis.data!.filter((v) => ["requested", "confirmed"].includes(v.status));
  const pendingApps = apps.data!.filter((a) => a.status === "submitted");
  const reserved = leases.data!.filter((l) => l.status === "pending_signature");

  return (
    <Shell roles={[...roles]} wide>
      <h1 className="text-2xl sm:text-3xl font-bold">Pipeline</h1>
      <p className="text-muted mt-1">From first question to signed lease.</p>
      <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4 mt-6 items-start">
        <Column title="Questions" count={questions.length}>
          {questions.map((i) => (
            <article key={i.id} className="card p-3 text-sm">
              <p className="font-semibold">{i.user_name}</p>
              <Link href={`/listings/${i.listing_id}`} className="text-xs text-muted hover:text-teal">{i.title}</Link>
              <p className="mt-2">“{i.message}”</p>
              <button className="btn btn-primary !py-1 text-xs mt-3" onClick={() => setReplyTo(i)}>Reply</button>
            </article>
          ))}
        </Column>
        <Column title="Viewings" count={viewings.length}>
          {viewings.map((v) => (
            <article key={v.id} className="card p-3 text-sm">
              <div className="flex justify-between gap-2"><p className="font-semibold">{v.user_name}</p><Badge s={v.status} /></div>
              <Link href={`/listings/${v.listing_id}`} className="text-xs text-muted hover:text-teal">{v.title}</Link>
              <p className="mt-2 font-medium">{when(v.slot)}</p>
              <div className="flex gap-2 mt-3">
                {v.status === "requested" && <button className="btn btn-primary !py-1 text-xs" disabled={!!busy} onClick={() => run(v.id, () => post(`/api/visits/${v.id}`, { status: "confirmed" }), "Viewing confirmed").then(reload)}>Confirm</button>}
                {v.status === "confirmed" && <button className="btn !py-1 text-xs" disabled={!!busy} onClick={() => run(v.id, () => post(`/api/visits/${v.id}`, { status: "done" }), "Marked as done").then(reload)}>Done</button>}
                <button className="btn !py-1 text-xs" disabled={!!busy} onClick={() => run(v.id, () => post(`/api/visits/${v.id}`, { status: "cancelled" }), "Viewing cancelled").then(reload)}>Cancel</button>
              </div>
            </article>
          ))}
        </Column>
        <Column title="Applications" count={pendingApps.length}>
          {pendingApps.map((a) => (
            <article key={a.id} className="card p-3 text-sm">
              <p className="font-semibold">{a.applicant_name}</p>
              <p className="text-xs text-muted">{a.property_name}, {a.label}</p>
              <dl className="grid grid-cols-2 gap-1 mt-2 text-xs">
                <dt className="text-muted">Move in</dt><dd>{date(a.move_in)}</dd>
                <dt className="text-muted">Term</dt><dd>{a.months} months</dd>
                <dt className="text-muted">Household</dt><dd>{a.household}</dd>
                <dt className="text-muted">Income</dt><dd className={a.income_to_rent >= 3 ? "text-good font-semibold" : "text-warn font-semibold"}>{a.income_to_rent}× rent</dd>
              </dl>
              {a.note && <p className="mt-2 text-xs text-muted">“{a.note}”</p>}
              <div className="flex gap-2 mt-3">
                <button className="btn btn-primary !py-1 text-xs" disabled={!!busy} onClick={() => run(a.id, () => post(`/api/applications/${a.id}/decision`, { decision: "approve" }), "Approved. Lease sent for signature").then(reload)}>Approve</button>
                <button className="btn btn-danger !py-1 text-xs" onClick={() => setRejecting(a)}>Decline</button>
              </div>
            </article>
          ))}
        </Column>
        <Column title="Awaiting signature" count={reserved.length}>
          {reserved.map((l) => (
            <Link key={l.id} href={`/leases/${l.id}`} className="card p-3 text-sm block hover:border-teal">
              <p className="font-semibold">{l.tenant_name}</p>
              <p className="text-xs text-muted">{l.property_name}, {l.label}{l.renewed_from ? " · renewal" : ""}</p>
              <p className="mt-2">{date(l.start_date)} · {money(l.rent_cents)}/mo</p>
              <p className="text-xs text-muted mt-1">Reserved, not yet a tenancy</p>
            </Link>
          ))}
        </Column>
      </div>
      <ReplyDialog inquiry={replyTo} onClose={() => setReplyTo(null)} onDone={() => { setReplyTo(null); void reload(); }} />
      <RejectDialog app={rejecting} onClose={() => setRejecting(null)} onDone={() => { setRejecting(null); void reload(); }} />
    </Shell>
  );
}

function ReplyDialog({ inquiry, onClose, onDone }: { inquiry: Inquiry | null; onClose: () => void; onDone: () => void }) {
  const [reply, setReply] = useState("");
  const { busy, run } = useAction();
  if (!inquiry) return null;
  return (
    <Dialog title={`Reply to ${inquiry.user_name}`} open onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await run("r", () => post(`/api/inquiries/${inquiry.id}/reply`, { reply }), "Reply sent")) { setReply(""); onDone(); } }}>
        <p className="text-sm rounded-xl bg-paper p-3">“{inquiry.message}”</p>
        <label className="label" htmlFor="rp">Your reply</label>
        <textarea id="rp" className="field min-h-24" required minLength={2} value={reply} onChange={(e) => setReply(e.target.value)} />
        <button className="btn btn-primary w-full" disabled={!!busy}>Send reply</button>
      </form>
    </Dialog>
  );
}

function RejectDialog({ app, onClose, onDone }: { app: Application | null; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const { busy, run } = useAction();
  if (!app) return null;
  return (
    <Dialog title={`Decline ${app.applicant_name}`} open onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await run("x", () => post(`/api/applications/${app.id}/decision`, { decision: "reject", reason }), "Application declined")) { setReason(""); onDone(); } }}>
        <label className="label" htmlFor="rr">Reason (shared with the applicant)</label>
        <input id="rr" className="field" required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="We went with an earlier move-in date" />
        <button className="btn btn-danger w-full" disabled={!!busy}>Decline</button>
      </form>
    </Dialog>
  );
}
