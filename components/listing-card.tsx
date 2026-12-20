import Link from "next/link";
import { Tile } from "./ui";
import { beds, money } from "@/lib/format";
import type { Hit } from "@/lib/client-types";

export function ListingCard({ h }: { h: Hit }) {
  return (
    <Link href={`/listings/${h.id}`} className="card overflow-hidden group hover:shadow-md transition block">
      <div className="relative">
        <Tile seed={h.property_id} text={h.city} className="h-36" />
        {h.distance_km != null && <span className="absolute top-3 left-3 rounded-full bg-white/90 px-2.5 py-0.5 text-xs font-semibold">{h.distance_km} km away</span>}
      </div>
      <div className="p-4">
        <p className="text-lg font-bold">{money(h.rent_cents)}<span className="text-sm font-medium text-muted"> /month</span></p>
        <p className="font-semibold mt-0.5 group-hover:text-teal">{h.title}</p>
        <p className="text-sm text-muted mt-1">{beds(h.beds)} · {h.baths} bath · {h.sqft} sq ft</p>
        <p className="text-sm text-muted">{h.property_name}, {h.city}</p>
      </div>
    </Link>
  );
}
