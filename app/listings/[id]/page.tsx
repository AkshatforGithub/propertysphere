"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Shell } from "@/components/shell";
import { Badge, Dialog, ErrorBox, Loading, Tile, useAction } from "@/components/ui";
import { post, useData } from "@/lib/api";
import { useDemoUser } from "@/lib/session";
import { beds, date, money, when } from "@/lib/format";
import type { ListingDetail } from "@/lib/client-types";

const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
const TIMES = Array.from({ length: 20 }, (_, i) => `${String(9 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

export default function Listing() {
  const { id } = useParams<{ id: string }>();
  const user = useDemoUser();
  const { data: l, error, loading, reload } = useData<ListingDetail>(user === undefined ? null : `/api/listings/${id}`);
  const [dialog, setDialog] = useState<null | "ask" | "visit" | "apply">(null);
  const { busy, run } = useAction();

  if (error) return <Shell><ErrorBox text={error} retry={reload} /></Shell>;
  if (loading || !l) return <Shell><Loading /></Shell>;

  const tenant = user?.role === "tenant";
  const app = l.mine?.application;
  const openApp = app && ["submitted", "approved"].includes(app.status);
  const close = () => setDialog(null);
  const done = async () => { close(); await reload(); };

  return (
    <Shell>
      <Link href="/" className="text-sm text-muted hover:text-ink">← Back to search</Link>
      <div className="grid lg:grid-cols-[1fr_340px] gap-6 mt-4">
        <div className="space-y-6">
          <Tile seed={l.property_id} text={l.city} className="h-56 sm:h-72 rounded-3xl" />
          <div>
            <div className="flex flex-wrap items-center gap-2"><Badge s={l.status} />{l.status === "reserved" && <span className="text-sm text-muted">Held for an approved applicant until they sign</span>}</div>
            <h1 className="text-2xl sm:text-3xl font-bold mt-2">{l.title}</h1>
            <p className="text-muted mt-1">{l.property_name} · {l.address}, {l.city}</p>
          </div>
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[["Rent", `${money(l.rent_cents)}/mo`], ["Deposit", money(l.deposit_cents)], ["Size", `${beds(l.beds)} · ${l.baths} bath`], ["Area", `${l.sqft} sq ft`]].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-paper p-3"><dt className="text-xs text-muted font-semibold">{k}</dt><dd className="font-bold mt-0.5">{v}</dd></div>
            ))}
          </dl>
          <p className="leading-relaxed">{l.description}</p>
          <p className="text-sm">Available from <b>{date(l.available_from)}</b> · <a href={l.map_url} target="_blank" rel="noreferrer" className="text-teal font-semibold">Open map ↗</a></p>

          {l.can_manage && (
            <div className="card p-4">
              <h2 className="font-bold mb-2">Listing history</h2>
              <ol className="text-sm space-y-1.5">
                {l.history.map((h, i) => <li key={i} className="flex gap-2"><span className="text-muted w-28 shrink-0">{date(h.at)}</span><Badge s={h.to_status} /><span className="text-muted">{h.note}</span></li>)}
              </ol>
            </div>
          )}
        </div>

        <aside className="card p-5 h-fit lg:sticky lg:top-20 space-y-4">
          <p className="text-2xl font-bold">{money(l.rent_cents)}<span className="text-base font-medium text-muted"> /month</span></p>
          {l.broker_name && <p className="text-sm text-muted">Let by {l.broker_name}</p>}

          {user === null && (
            <div className="space-y-2">
              <p className="text-sm">Sign in to ask a question, book a viewing or apply.</p>
              <Link href={`/login?next=/listings/${l.id}`} className="btn btn-primary w-full">Sign in</Link>
            </div>
          )}

          {tenant && (
            <div className="space-y-2">
              {openApp ? (
                <div className="rounded-xl bg-teal-soft p-3 text-sm">
                  <p className="font-semibold">Your application: <Badge s={app!.status} /></p>
                  <p className="mt-1 text-muted">Move in {date(app!.move_in)} for {app!.months} months.</p>
                  <Link href="/home" className="text-teal font-semibold mt-1 inline-block">Go to My home →</Link>
                </div>
              ) : l.status === "live" ? (
                <button className="btn btn-primary w-full" onClick={() => setDialog("apply")}>Apply for this home</button>
              ) : null}
              {l.status === "live" && <button className="btn w-full" onClick={() => setDialog("visit")}>Book a viewing</button>}
              <button className="btn w-full" onClick={() => setDialog("ask")}>Ask a question</button>
            </div>
          )}

          {l.can_manage && (
            <div className="space-y-2">
              <p className="text-sm text-muted">You manage this listing.</p>
              <div className="flex flex-wrap gap-2">
                {l.status === "draft" || l.status === "paused" ? (
                  <button className="btn btn-primary" disabled={!!busy} onClick={() => run("live", () => post(`/api/listings/${l.id}/status`, { status: "live" }), "Listing is live").then(reload)}>Publish</button>
                ) : null}
                {l.status === "live" && <button className="btn" disabled={!!busy} onClick={() => run("pause", () => post(`/api/listings/${l.id}/status`, { status: "paused" }), "Listing paused").then(reload)}>Pause</button>}
              </div>
            </div>
          )}

          {!!l.mine?.visits.length && (
            <div className="border-t border-line pt-3 text-sm space-y-1"><p className="font-semibold">Your viewings</p>
              {l.mine.visits.map((v) => <p key={v.id} className="flex justify-between gap-2"><span>{when(v.slot)}</span><Badge s={v.status} /></p>)}
            </div>
          )}
          {!!l.mine?.inquiries.length && (
            <div className="border-t border-line pt-3 text-sm space-y-2"><p className="font-semibold">Your questions</p>
              {l.mine.inquiries.map((q) => <div key={q.id}><p>{q.message}</p>{q.reply ? <p className="text-teal-deep mt-0.5">↳ {q.reply}</p> : <p className="text-muted text-xs">Waiting for a reply</p>}</div>)}
            </div>
          )}
        </aside>
      </div>

      <AskDialog open={dialog === "ask"} onClose={close} onDone={done} listingId={l.id} />
      <VisitDialog open={dialog === "visit"} onClose={close} onDone={done} listingId={l.id} />
      <ApplyDialog open={dialog === "apply"} onClose={close} onDone={done} l={l} />
    </Shell>
  );
}

type DialogProps = { open: boolean; onClose: () => void; onDone: () => void };

function AskDialog({ open, onClose, onDone, listingId }: DialogProps & { listingId: string }) {
  const [message, setMessage] = useState("");
  const { busy, run } = useAction();
  return (
    <Dialog title="Ask a question" open={open} onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await run("ask", () => post("/api/inquiries", { listing_id: listingId, message }), "Question sent")) { setMessage(""); onDone(); } }}>
        <label className="label" htmlFor="msg">Your question</label>
        <textarea id="msg" className="field min-h-28" required minLength={5} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Is parking included?" />
        <button className="btn btn-primary w-full" disabled={!!busy}>{busy ? "Sending…" : "Send"}</button>
      </form>
    </Dialog>
  );
}

function VisitDialog({ open, onClose, onDone, listingId }: DialogProps & { listingId: string }) {
  const [day, setDay] = useState(plusDays(1));
  const [time, setTime] = useState("17:00");
  const { busy, run } = useAction();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const slot = new Date(`${day}T${time}:00`).toISOString();
    if (await run("visit", () => post("/api/visits", { listing_id: listingId, slot }), "Viewing requested")) onDone();
  };
  return (
    <Dialog title="Book a viewing" open={open} onClose={onClose}>
      <form className="space-y-3" onSubmit={submit}>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label" htmlFor="day">Day</label><input id="day" type="date" className="field" min={plusDays(1)} max={plusDays(60)} value={day} onChange={(e) => setDay(e.target.value)} required /></div>
          <div><label className="label" htmlFor="time">Time</label><select id="time" className="field" value={time} onChange={(e) => setTime(e.target.value)}>{TIMES.map((t) => <option key={t}>{t}</option>)}</select></div>
        </div>
        <p className="text-xs text-muted">The broker confirms the time. Each slot can only be booked once.</p>
        <button className="btn btn-primary w-full" disabled={!!busy}>{busy ? "Booking…" : "Request viewing"}</button>
      </form>
    </Dialog>
  );
}

function ApplyDialog({ open, onClose, onDone, l }: DialogProps & { l: ListingDetail }) {
  const first = l.available_from > today() ? l.available_from : today();
  const [f, setF] = useState({ move_in: first, months: "12", household: "1", income: "", note: "" });
  const { busy, run } = useAction();
  const ratio = f.income ? Number(f.income) / (l.rent_cents / 100) : 0;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = { listing_id: l.id, move_in: f.move_in, months: Number(f.months), household: Number(f.household), monthly_income_cents: Math.round(Number(f.income) * 100), note: f.note };
    if (await run("apply", () => post("/api/applications", body), "Application sent")) onDone();
  };
  return (
    <Dialog title="Apply for this home" open={open} onClose={onClose}>
      <form className="space-y-3" onSubmit={submit}>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label" htmlFor="mi">Move-in date</label><input id="mi" type="date" className="field" min={first} value={f.move_in} onChange={(e) => setF({ ...f, move_in: e.target.value })} required /></div>
          <div><label className="label" htmlFor="mo">Lease length</label><select id="mo" className="field" value={f.months} onChange={(e) => setF({ ...f, months: e.target.value })}>{[6, 9, 12, 18, 24].map((m) => <option key={m} value={m}>{m} months</option>)}</select></div>
          <div><label className="label" htmlFor="hh">People</label><input id="hh" type="number" min={1} max={10} className="field" value={f.household} onChange={(e) => setF({ ...f, household: e.target.value })} required /></div>
          <div><label className="label" htmlFor="inc">Monthly income ($)</label><input id="inc" inputMode="numeric" className="field" value={f.income} onChange={(e) => setF({ ...f, income: e.target.value.replace(/\D/g, "") })} required /></div>
        </div>
        {ratio > 0 && <p className={`text-xs ${ratio >= 3 ? "text-good" : "text-warn"}`}>Income is {ratio.toFixed(1)}× the rent{ratio < 3 ? " (most landlords look for 3×)" : ""}.</p>}
        <div><label className="label" htmlFor="note">Note to the landlord (optional)</label><textarea id="note" className="field" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
        <p className="text-xs text-muted">Approval reserves the home for you. It becomes yours once you sign the lease and pay the {money(l.deposit_cents)} deposit.</p>
        <button className="btn btn-primary w-full" disabled={!!busy}>{busy ? "Sending…" : "Send application"}</button>
      </form>
    </Dialog>
  );
}
