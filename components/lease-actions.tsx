"use client";
import { useState } from "react";
import { Dialog, useAction } from "./ui";
import { newKey, post } from "@/lib/api";
import { date, money } from "@/lib/format";
import type { LeaseSummary, Period } from "@/lib/client-types";

/** Sign a pending lease. New leases also charge the deposit; renewals carry the held deposit over. */
export function SignDialog({ lease, open, onClose, onDone }: { lease: LeaseSummary; open: boolean; onClose: () => void; onDone: () => void }) {
  const [agree, setAgree] = useState(false);
  const [other, setOther] = useState("");
  const [card, setCard] = useState<"ok" | "fail">("ok");
  const { busy, run } = useAction();
  const renewal = !!lease.renewed_from;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const occupants = other.trim() ? [{ name: other.trim(), relation: "household" }] : [];
    if (await run("sign", () => post(`/api/leases/${lease.id}/sign`, { occupants, simulate: card }, newKey("sign")), renewal ? "Renewal signed" : "Lease signed. Welcome home!")) onDone();
  };
  return (
    <Dialog title={renewal ? "Sign your renewal" : "Sign lease and pay deposit"} open={open} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <dl className="rounded-xl bg-paper p-3 text-sm grid grid-cols-2 gap-y-1">
          <dt className="text-muted">Home</dt><dd className="font-semibold">{lease.property_name}, {lease.label}</dd>
          <dt className="text-muted">Dates</dt><dd className="font-semibold">{date(lease.start_date)} – {date(lease.end_date)}</dd>
          <dt className="text-muted">Rent</dt><dd className="font-semibold">{money(lease.rent_cents)} / month</dd>
          <dt className="text-muted">{renewal ? "Deposit" : "Pay now"}</dt><dd className="font-semibold">{renewal ? "Carried over" : money(lease.deposit_cents)}</dd>
        </dl>
        <div><label className="label" htmlFor="occ">Anyone living with you? (optional)</label><input id="occ" className="field" placeholder="Full name" value={other} onChange={(e) => setOther(e.target.value)} /></div>
        {!renewal && (
          <fieldset><legend className="label">Test card</legend>
            <div className="flex gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="radio" checked={card === "ok"} onChange={() => setCard("ok")} />Approves</label>
              <label className="flex items-center gap-2"><input type="radio" checked={card === "fail"} onChange={() => setCard("fail")} />Declines</label>
            </div>
          </fieldset>
        )}
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>I agree to the lease terms. <span className="text-muted">This is a sandbox test signature and is not legally binding.</span></span>
        </label>
        <button className="btn btn-primary w-full" disabled={!agree || !!busy}>{busy ? "Signing…" : renewal ? "Sign renewal" : `Sign and pay ${money(lease.deposit_cents)}`}</button>
      </form>
    </Dialog>
  );
}

export function PayDialog({ period, open, onClose, onDone }: { period: Pick<Period, "id" | "due_date" | "amount_cents" | "status"> | null; open: boolean; onClose: () => void; onDone: () => void }) {
  const [card, setCard] = useState<"ok" | "fail" | "timeout">("ok");
  const { busy, run } = useAction();
  if (!period) return null;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await run("pay", () => post("/api/rent/pay", { schedule_id: Number(period.id), amount_cents: period.amount_cents, simulate: card }, newKey("rent")), "Rent paid")) onDone();
  };
  return (
    <Dialog title="Pay rent" open={open} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <div className="rounded-xl bg-paper p-4 text-center">
          <p className="text-sm text-muted">Due {date(period.due_date)}{period.status === "overdue" && <span className="text-bad font-semibold"> · overdue</span>}</p>
          <p className="text-3xl font-bold mt-1">{money(period.amount_cents, { cents: true })}</p>
        </div>
        <fieldset><legend className="label">Test card</legend>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="radio" checked={card === "ok"} onChange={() => setCard("ok")} />Approves</label>
            <label className="flex items-center gap-2"><input type="radio" checked={card === "fail"} onChange={() => setCard("fail")} />Declines</label>
            <label className="flex items-center gap-2"><input type="radio" checked={card === "timeout"} onChange={() => setCard("timeout")} />Times out</label>
          </div>
        </fieldset>
        <button className="btn btn-primary w-full" disabled={!!busy}>{busy ? "Paying…" : `Pay ${money(period.amount_cents, { cents: true })}`}</button>
      </form>
    </Dialog>
  );
}

/** Applied → Approved → Signed: the three steps between an application and a confirmed tenancy. */
export function Progress({ step, rejected }: { step: 1 | 2 | 3; rejected?: boolean }) {
  const steps = ["Applied", "Approved", "Signed & moved in"];
  return (
    <ol className="flex items-center gap-2 text-xs font-semibold" aria-label="Application progress">
      {steps.map((s, i) => {
        const done = i < step;
        const bad = rejected && i === 1;
        return (
          <li key={s} className="flex items-center gap-2 flex-1 last:flex-none">
            <span className={`h-6 w-6 shrink-0 rounded-full grid place-items-center ${bad ? "bg-bad text-white" : done ? "bg-teal text-white" : "bg-stone-100 text-muted"}`}>{bad ? "×" : done ? "✓" : i + 1}</span>
            <span className={`whitespace-nowrap ${done || bad ? "" : "text-muted"}`}>{bad ? "Not accepted" : s}</span>
            {i < 2 && <span className={`h-0.5 flex-1 rounded ${i + 1 < step ? "bg-teal" : "bg-stone-200"}`} />}
          </li>
        );
      })}
    </ol>
  );
}
