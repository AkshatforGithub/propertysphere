"use client";
import { useState } from "react";
import { useToast } from "./toast";
import { label } from "@/lib/format";

const TONES: Record<string, string> = {
  good: "bg-green-50 text-good", warn: "bg-amber-50 text-warn", bad: "bg-red-50 text-bad", teal: "bg-teal-soft text-teal-deep", grey: "bg-stone-100 text-muted",
};
const STATUS_TONE: Record<string, keyof typeof TONES> = {
  live: "good", active: "good", paid: "good", approved: "good", answered: "good", confirmed: "good", resolved: "good", held: "teal", refunded: "grey", succeeded: "good",
  reserved: "warn", pending_signature: "warn", submitted: "warn", due: "warn", open: "warn", requested: "warn", assigned: "teal", in_progress: "teal", partially_refunded: "grey",
  overdue: "bad", rejected: "bad", failed: "bad", urgent: "bad", cancelled: "grey", withdrawn: "grey", ended: "grey", closed: "grey", draft: "grey", paused: "grey", let: "teal", done: "grey",
  pending: "warn", forfeited: "bad", normal: "grey", low: "grey",
};

export function Badge({ s, children }: { s?: string; children?: React.ReactNode }) {
  const tone = TONES[STATUS_TONE[s ?? ""] ?? "grey"];
  const text = children ?? (s === "pending_signature" ? "Awaiting signature" : s === "let" ? "Let" : label(s ?? ""));
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${tone}`}>{text}</span>;
}

export const Loading = ({ text = "Loading" }: { text?: string }) => (
  <div className="py-10 text-center text-muted text-sm" role="status"><span className="inline-block h-4 w-4 mr-2 align-[-2px] rounded-full border-2 border-teal border-t-transparent animate-spin" />{text}…</div>
);
export const ErrorBox = ({ text, retry }: { text: string; retry?: () => void }) => (
  <div role="alert" className="card border-red-200 bg-red-50/50 p-4 text-sm text-bad flex items-center justify-between gap-3">
    <span>{text}</span>{retry && <button className="btn" onClick={retry}>Try again</button>}
  </div>
);
export const Empty = ({ title, hint }: { title: string; hint?: string }) => (
  <div className="rounded-2xl border border-dashed border-line p-8 text-center">
    <p className="font-semibold">{title}</p>{hint && <p className="text-sm text-muted mt-1">{hint}</p>}
  </div>
);

export function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="space-y-3 min-w-0">
      <div className="flex items-end justify-between gap-3"><h2 className="text-lg font-bold">{title}</h2>{action}</div>
      {children}
    </section>
  );
}

export const Stat = ({ k, v, hint }: { k: string; v: React.ReactNode; hint?: string }) => (
  <div className="card p-4">
    <p className="text-xs font-semibold uppercase tracking-wide text-muted">{k}</p>
    <p className="text-2xl font-bold mt-1">{v}</p>
    {hint && <p className="text-xs text-muted mt-1">{hint}</p>}
  </div>
);

const TILE = ["from-teal-100 to-emerald-50", "from-amber-100 to-orange-50", "from-sky-100 to-cyan-50", "from-rose-100 to-pink-50"];
/** Soft gradient tile in place of a photo. */
export function Tile({ seed, text, className = "" }: { seed: string; text: string; className?: string }) {
  const i = [...seed].reduce((s, c) => s + c.charCodeAt(0), 0) % TILE.length;
  return (
    <div aria-hidden className={`bg-gradient-to-br ${TILE[i]} flex items-center justify-center ${className}`}>
      <span className="text-3xl font-black text-ink/15 tracking-tight">{text}</span>
    </div>
  );
}

/** Runs an action with a busy state and a toast for the outcome. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (id: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(id);
    try { await fn(); if (ok) toast(ok); return true; }
    catch (e) { toast((e as Error).message, "error"); return false; }
    finally { setBusy(null); }
  };
  return { busy, run };
}

/** Small modal dialog used for forms. */
export function Dialog({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: React.ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/30 p-0 sm:p-4" onClick={onClose} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl p-5 shadow-xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-bold">{title}</h3>
          <button className="text-muted hover:text-ink text-xl leading-none px-2" onClick={onClose} aria-label="Close">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}
