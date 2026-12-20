"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Shell } from "@/components/shell";
import { Badge, Dialog, ErrorBox, Loading, Section, useAction } from "@/components/ui";
import { PayDialog, SignDialog } from "@/components/lease-actions";
import { openDoc, post, postForm, useData } from "@/lib/api";
import { useDemoUser } from "@/lib/session";
import { date, label, money } from "@/lib/format";
import type { LeaseDetail, Period } from "@/lib/client-types";

export default function Lease() {
  const { id } = useParams<{ id: string }>();
  const user = useDemoUser();
  const { data: l, error, loading, reload } = useData<LeaseDetail>(`/api/leases/${id}`);
  const [pay, setPay] = useState<Period | null>(null);
  const [dialog, setDialog] = useState<null | "sign" | "renew" | "end" | "cancel" | "deposit">(null);
  const { run } = useAction();

  if (error) return <Shell><ErrorBox text={error} retry={reload} /></Shell>;
  if (loading || !l || !user) return <Shell><Loading /></Shell>;
  const tenant = user.id === l.tenant_id;
  const manager = !tenant;
  const close = () => setDialog(null);
  const done = () => { close(); void reload(); };
  const paidCount = l.schedule.filter((p) => p.status === "paid").length;

  return (
    <Shell>
      <Link href={tenant ? "/home" : "/leases"} className="text-sm text-muted hover:text-ink">← Back</Link>
      <div className="flex flex-wrap items-start justify-between gap-3 mt-3">
        <div>
          <h1 className="text-2xl font-bold">Lease {l.id} <Badge s={l.status} /></h1>
          <p className="text-muted mt-1">{l.property_name}, {l.label} · {l.tenant_name}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {tenant && l.status === "pending_signature" && <button className="btn btn-primary" onClick={() => setDialog("sign")}>Sign</button>}
          {manager && l.status === "active" && <><button className="btn" onClick={() => setDialog("renew")}>Offer renewal</button><button className="btn btn-danger" onClick={() => setDialog("end")}>End lease</button></>}
          {manager && l.status === "pending_signature" && <button className="btn btn-danger" onClick={() => setDialog("cancel")}>Cancel</button>}
          {manager && l.status === "ended" && l.deposit?.status === "held" && <button className="btn btn-primary" onClick={() => setDialog("deposit")}>Settle deposit</button>}
        </div>
      </div>

      <div className="grid sm:grid-cols-4 gap-3 mt-6">
        {[["Term", `${date(l.start_date)} – ${date(l.end_date)}`], ["Rent", `${money(l.rent_cents)}/mo`], ["Paid", `${paidCount} of ${l.schedule.length} months`],
          ["Deposit", l.deposit ? `${money(l.deposit.amount_cents)} · ${label(l.deposit.status)}` : "—"]].map(([k, v]) => (
          <div key={k} className="card p-4"><p className="text-xs font-semibold text-muted uppercase tracking-wide">{k}</p><p className="font-bold mt-1">{v}</p></div>
        ))}
      </div>
      {l.signature_ref && <p className="text-xs text-muted mt-2">Signed via sandbox envelope {l.signature_ref}. Test signature, not legally binding.</p>}

      <div className="grid lg:grid-cols-[1.4fr_1fr] gap-6 mt-8">
        <Section title="Rent schedule">
          {!l.schedule.length ? <p className="text-sm text-muted">The schedule is created when the lease is signed.</p> : (
            <div className="card overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-muted"><tr><th className="p-3 font-semibold">Period</th><th className="p-3 font-semibold hidden sm:table-cell">Due</th><th className="p-3 font-semibold text-right">Amount</th><th className="p-3 font-semibold">Status</th><th className="p-3" /></tr></thead>
                <tbody className="divide-y divide-line">
                  {l.schedule.map((p) => (
                    <tr key={p.id}>
                      <td className="p-3 whitespace-nowrap">{date(p.period_start)}</td>
                      <td className="p-3 whitespace-nowrap hidden sm:table-cell">{date(p.due_date)}</td>
                      <td className="p-3 text-right tabular-nums">{money(p.amount_cents, { cents: true })}</td>
                      <td className="p-3"><Badge s={p.status} /></td>
                      <td className="p-3 text-right">{tenant && l.status === "active" && p.status !== "paid" && <button className="btn !py-1 text-xs" onClick={() => setPay(p)}>Pay</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>

        <div className="space-y-6 min-w-0">
          <Section title="Payments">
            {!l.payments.length ? <p className="text-sm text-muted">No payments yet.</p> : (
              <ul className="card divide-y divide-line text-sm">
                {l.payments.slice(0, 8).map((p) => (
                  <li key={p.id} className="p-3 flex justify-between gap-2">
                    <span><span className="font-semibold">{label(p.kind)}</span> · {date(p.created_at)}{p.error && <span className="block text-xs text-bad">{p.error}</span>}</span>
                    <span className="text-right"><span className="tabular-nums font-semibold">{money(p.amount_cents, { cents: true })}</span><br /><Badge s={p.status} /></span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="People on the lease">
            <ul className="text-sm space-y-1">{l.occupants.length ? l.occupants.map((o) => <li key={o.name}>{o.name} <span className="text-muted">· {o.relation}</span></li>) : <li className="text-muted">Added when the lease is signed.</li>}</ul>
          </Section>
          <Section title="Documents" action={<UploadButton leaseId={l.id} tenant={tenant} onDone={reload} />}>
            <ul className="space-y-2">
              {l.documents.map((d) => (
                <li key={d.id}><button className="card w-full p-3 text-left text-sm flex justify-between items-center hover:border-teal" onClick={() => run("d", () => openDoc(d.id))}>
                  <span><span className="font-semibold">{d.name}</span><span className="block text-xs text-muted">{label(d.kind)} · {d.visibility}</span></span><span className="text-teal">Open ↗</span></button></li>
              ))}
              {!l.documents.length && <li className="text-sm text-muted">No documents.</li>}
            </ul>
          </Section>
          {l.deposit && l.deposit.status !== "held" && l.deposit.status !== "pending" && (
            <Section title="Deposit settlement">
              <div className="card p-4 text-sm space-y-1">
                {l.deposit.deductions.map((d, i) => <p key={i} className="flex justify-between"><span>{d.reason}</span><span>-{money(d.amount_cents, { cents: true })}</span></p>)}
                <p className="flex justify-between font-bold border-t border-line pt-1"><span>Refunded</span><span>{money(l.deposit.refund_cents, { cents: true })}</span></p>
              </div>
            </Section>
          )}
        </div>
      </div>

      <PayDialog period={pay} open={!!pay} onClose={() => setPay(null)} onDone={() => { setPay(null); void reload(); }} />
      {dialog === "sign" && <SignDialog lease={l} open onClose={close} onDone={done} />}
      <RenewDialog open={dialog === "renew"} l={l} onClose={close} onDone={done} />
      <EndDialog open={dialog === "end"} l={l} onClose={close} onDone={done} />
      <CancelDialog open={dialog === "cancel"} l={l} onClose={close} onDone={done} />
      <DepositDialog open={dialog === "deposit"} l={l} onClose={close} onDone={done} />
    </Shell>
  );
}

type P = { open: boolean; l: LeaseDetail; onClose: () => void; onDone: () => void };

function RenewDialog({ open, l, onClose, onDone }: P) {
  const [months, setMonths] = useState("12");
  const [rent, setRent] = useState(String(l.rent_cents / 100));
  const { busy, run } = useAction();
  const max = Math.round(l.rent_cents * 1.1) / 100;
  return (
    <Dialog title="Offer a renewal" open={open} onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await run("r", () => post(`/api/leases/${l.id}/renew`, { months: Number(months), rent_cents: Math.round(Number(rent) * 100) }), "Renewal sent to the tenant")) onDone(); }}>
        <p className="text-sm text-muted">Starts {date(l.end_date)}, the day the current lease ends.</p>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label" htmlFor="m">Length</label><select id="m" className="field" value={months} onChange={(e) => setMonths(e.target.value)}>{[6, 12, 18, 24].map((m) => <option key={m} value={m}>{m} months</option>)}</select></div>
          <div><label className="label" htmlFor="r">Rent ($/mo)</label><input id="r" className="field" inputMode="decimal" value={rent} onChange={(e) => setRent(e.target.value)} /></div>
        </div>
        <p className="text-xs text-muted">Rent can rise by up to 10% (max {money(max * 100)}).</p>
        <button className="btn btn-primary w-full" disabled={!!busy}>Send offer</button>
      </form>
    </Dialog>
  );
}

function EndDialog({ open, l, onClose, onDone }: P) {
  const [end, setEnd] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState("");
  const { busy, run } = useAction();
  return (
    <Dialog title="End this lease" open={open} onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await run("e", () => post(`/api/leases/${l.id}/end`, { end_date: end, reason }), "Lease ended, unit back on the market")) onDone(); }}>
        <div><label className="label" htmlFor="ed">Last day (exclusive)</label><input id="ed" type="date" className="field" value={end} max={l.end_date} onChange={(e) => setEnd(e.target.value)} /></div>
        <div><label className="label" htmlFor="rs">Reason</label><input id="rs" className="field" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Tenant moving out" /></div>
        <p className="text-xs text-muted">Unbilled months after this date are removed. Settle the deposit afterwards.</p>
        <button className="btn btn-danger w-full" disabled={!!busy}>End lease</button>
      </form>
    </Dialog>
  );
}

function CancelDialog({ open, l, onClose, onDone }: P) {
  const [reason, setReason] = useState("");
  const { busy, run } = useAction();
  return (
    <Dialog title="Cancel unsigned lease" open={open} onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await run("c", () => post(`/api/leases/${l.id}/cancel`, { reason }), "Lease cancelled")) onDone(); }}>
        <div><label className="label" htmlFor="cr">Reason (sent to the tenant)</label><input id="cr" className="field" required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        <button className="btn btn-danger w-full" disabled={!!busy}>Cancel lease</button>
      </form>
    </Dialog>
  );
}

function DepositDialog({ open, l, onClose, onDone }: P) {
  const [rows, setRows] = useState([{ reason: "", amount: "" }]);
  const { busy, run } = useAction();
  const held = l.deposit?.amount_cents ?? 0;
  const deductions = rows.filter((r) => r.reason && Number(r.amount) > 0).map((r) => ({ reason: r.reason, amount_cents: Math.round(Number(r.amount) * 100) }));
  const total = deductions.reduce((s, d) => s + d.amount_cents, 0);
  return (
    <Dialog title="Settle deposit" open={open} onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await run("d", () => post(`/api/leases/${l.id}/deposit`, { deductions }), "Deposit settled")) onDone(); }}>
        <p className="text-sm">Held: <b>{money(held, { cents: true })}</b></p>
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[1fr_110px] gap-2">
            <input aria-label="Deduction reason" className="field" placeholder="Reason (e.g. cleaning)" value={r.reason} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, reason: e.target.value } : x)))} />
            <input aria-label="Deduction amount" className="field" inputMode="decimal" placeholder="$" value={r.amount} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
          </div>
        ))}
        {rows.length < 5 && <button type="button" className="text-sm text-teal font-semibold" onClick={() => setRows([...rows, { reason: "", amount: "" }])}>+ Add deduction</button>}
        <p className={`text-sm ${total > held ? "text-bad" : ""}`}>Refund to tenant: <b>{money(Math.max(held - total, 0), { cents: true })}</b>{total > held && " (deductions exceed the deposit)"}</p>
        <button className="btn btn-primary w-full" disabled={!!busy || total > held}>Settle and refund</button>
      </form>
    </Dialog>
  );
}

function UploadButton({ leaseId, tenant, onDone }: { leaseId: string; tenant: boolean; onDone: () => void }) {
  const { busy, run } = useAction();
  return (
    <label className="btn !py-1 text-xs cursor-pointer">
      {busy ? "Uploading…" : "Upload"}
      <input type="file" className="sr-only" accept=".pdf,.png,.jpg,.jpeg,.txt" onChange={async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const fd = new FormData();
        fd.set("file", file); fd.set("lease_id", leaseId);
        fd.set("kind", tenant ? "id_proof" : "other"); fd.set("visibility", "parties");
        if (await run("u", () => postForm("/api/documents", fd), "Document uploaded")) onDone();
        e.target.value = "";
      }} />
    </label>
  );
}
