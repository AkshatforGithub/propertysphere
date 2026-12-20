"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Shell } from "@/components/shell";
import { Badge, Dialog, ErrorBox, Loading, Section, useAction } from "@/components/ui";
import { openDoc, post, useData } from "@/lib/api";
import { beds, date, label, money } from "@/lib/format";

type Unit = {
  id: string; label: string; beds: number; baths: number; sqft: number; rent_cents: number; deposit_cents: number;
  listing_id: string | null; listing_status: string | null; listing_title: string | null;
  lease: { id: string; tenant_name: string; start_date: string; end_date: string; status: string } | null;
};
type Property = { id: string; name: string; address: string; city: string; kind: string; owner_name: string; broker_name: string | null; units: Unit[] };
type Doc = { id: string; name: string; kind: string; visibility: string };

export default function PropertyPage() {
  const { id } = useParams<{ id: string }>();
  const p = useData<Property>(`/api/properties/${id}`);
  const docs = useData<Doc[]>(`/api/documents?property_id=${id}`);
  const [addUnit, setAddUnit] = useState(false);
  const [listFor, setListFor] = useState<Unit | null>(null);
  const { busy, run } = useAction();
  if (p.error) return <Shell roles={["owner", "broker", "admin"]}><ErrorBox text={p.error} retry={p.reload} /></Shell>;
  if (p.loading) return <Shell roles={["owner", "broker", "admin"]}><Loading /></Shell>;
  const d = p.data!;
  const setStatus = (u: Unit, status: string, msg: string) => run(u.id, () => post(`/api/listings/${u.listing_id}/status`, { status }), msg).then(p.reload);
  return (
    <Shell roles={["owner", "broker", "admin"]}>
      <Link href="/portfolio" className="text-sm text-muted hover:text-ink">← Portfolio</Link>
      <h1 className="text-2xl font-bold mt-3">{d.name}</h1>
      <p className="text-muted">{d.address}, {d.city} · {label(d.kind)} · owner {d.owner_name}{d.broker_name ? ` · broker ${d.broker_name}` : ""}</p>

      <div className="mt-6 space-y-8">
        <Section title="Units" action={<button className="btn" onClick={() => setAddUnit(true)}>+ Add unit</button>}>
          <ul className="space-y-3">
            {d.units.map((u) => (
              <li key={u.id} className="card p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">{u.label} <span className="text-muted font-normal">· {beds(u.beds)}, {u.baths} bath, {u.sqft} sq ft · {money(u.rent_cents)}/mo</span></p>
                  {u.lease ? (
                    <p className="text-sm mt-0.5"><Link href={`/leases/${u.lease.id}`} className="text-teal font-semibold">{u.lease.tenant_name}</Link> · {date(u.lease.start_date)} – {date(u.lease.end_date)} <Badge s={u.lease.status} /></p>
                  ) : <p className="text-sm text-muted mt-0.5">Vacant</p>}
                </div>
                <div className="flex items-center gap-2">
                  {u.listing_id ? <Link href={`/listings/${u.listing_id}`}><Badge s={u.listing_status!} /></Link> : <span className="text-xs text-muted">Not listed</span>}
                  {!u.listing_id && <button className="btn !py-1 text-xs" onClick={() => setListFor(u)}>Create listing</button>}
                  {(u.listing_status === "draft" || u.listing_status === "paused") && <button className="btn btn-primary !py-1 text-xs" disabled={!!busy} onClick={() => setStatus(u, "live", "Listing is live")}>Publish</button>}
                  {u.listing_status === "live" && <button className="btn !py-1 text-xs" disabled={!!busy} onClick={() => setStatus(u, "paused", "Listing paused")}>Pause</button>}
                </div>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Documents">
          <ul className="grid sm:grid-cols-2 gap-2">
            {(docs.data ?? []).map((x) => (
              <li key={x.id}><button className="card w-full p-3 text-left text-sm flex justify-between hover:border-teal" onClick={() => run("d", () => openDoc(x.id))}>
                <span><span className="font-semibold">{x.name}</span><span className="block text-xs text-muted">{label(x.kind)} · {x.visibility}</span></span><span className="text-teal">Open ↗</span></button></li>
            ))}
          </ul>
        </Section>
      </div>
      <UnitDialog open={addUnit} propertyId={d.id} onClose={() => setAddUnit(false)} onDone={() => { setAddUnit(false); void p.reload(); }} />
      <ListingDialog unit={listFor} onClose={() => setListFor(null)} onDone={() => { setListFor(null); void p.reload(); }} />
    </Shell>
  );
}

function UnitDialog({ open, propertyId, onClose, onDone }: { open: boolean; propertyId: string; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ label: "", beds: "1", baths: "1", sqft: "", rent: "", deposit: "" });
  const { busy, run } = useAction();
  const n = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = { label: f.label, beds: Number(f.beds), baths: Number(f.baths), sqft: Number(f.sqft), rent_cents: Math.round(Number(f.rent) * 100), deposit_cents: Math.round(Number(f.deposit || f.rent) * 100) };
    if (await run("u", () => post(`/api/properties/${propertyId}/units`, body), "Unit added")) onDone();
  };
  return (
    <Dialog title="Add a unit" open={open} onClose={onClose}>
      <form className="grid grid-cols-2 gap-3" onSubmit={submit}>
        <div className="col-span-2"><label className="label" htmlFor="ul">Name</label><input id="ul" className="field" required value={f.label} onChange={n("label")} placeholder="Apt 301" /></div>
        <div><label className="label" htmlFor="ub">Bedrooms</label><input id="ub" type="number" min={0} max={10} className="field" value={f.beds} onChange={n("beds")} /></div>
        <div><label className="label" htmlFor="uba">Bathrooms</label><input id="uba" type="number" min={1} max={10} className="field" value={f.baths} onChange={n("baths")} /></div>
        <div><label className="label" htmlFor="us">Sq ft</label><input id="us" type="number" min={1} className="field" required value={f.sqft} onChange={n("sqft")} /></div>
        <div><label className="label" htmlFor="ur">Rent ($/mo)</label><input id="ur" type="number" min={1} className="field" required value={f.rent} onChange={n("rent")} /></div>
        <div className="col-span-2"><label className="label" htmlFor="ud">Deposit ($, defaults to one month)</label><input id="ud" type="number" min={0} className="field" value={f.deposit} onChange={n("deposit")} /></div>
        <button className="btn btn-primary col-span-2" disabled={!!busy}>Add unit</button>
      </form>
    </Dialog>
  );
}

function ListingDialog({ unit, onClose, onDone }: { unit: Unit | null; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const { busy, run } = useAction();
  if (!unit) return null;
  return (
    <Dialog title={`List ${unit.label}`} open onClose={onClose}>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await run("l", () => post("/api/listings", { unit_id: unit.id, title, description }), "Draft listing created; publish it when ready")) onDone(); }}>
        <div><label className="label" htmlFor="lt">Headline</label><input id="lt" className="field" required minLength={4} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Sunny 1-bed near the park" /></div>
        <div><label className="label" htmlFor="ld">Description</label><textarea id="ld" className="field min-h-24" value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        <button className="btn btn-primary w-full" disabled={!!busy}>Save as draft</button>
      </form>
    </Dialog>
  );
}
