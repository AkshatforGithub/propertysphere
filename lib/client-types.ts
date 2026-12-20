export type Hit = {
  id: string; title: string; status: string; available_from: string; unit_id: string; label: string; beds: number; baths: number; sqft: number;
  rent_cents: number; deposit_cents: number; property_id: string; property_name: string; address: string; city: string; kind: string; distance_km: number | null;
};
export type ListingDetail = Hit & {
  description: string; lat: number; lng: number; map_url: string; can_manage: boolean; broker_name: string | null;
  history: { from_status: string | null; to_status: string; note: string | null; at: string }[];
  mine: null | {
    inquiries: { id: string; message: string; reply: string | null; status: string }[];
    visits: { id: string; slot: string; status: string }[];
    application: { id: string; status: string; move_in: string; months: number } | null;
  };
};
export type Application = {
  id: string; listing_id: string; unit_id: string; applicant_id: string; applicant_name: string; move_in: string; months: number; household: number;
  monthly_income_cents: number; income_to_rent: number; note: string; status: string; reason: string | null; title: string; label: string; property_name: string;
  rent_cents: number; lease_id: string | null; lease_status: string | null; created_at: string;
};
export type Inquiry = { id: string; listing_id: string; title: string; user_name?: string; message: string; reply: string | null; status: string; created_at: string };
export type Visit = { id: string; listing_id: string; title: string; user_name?: string; slot: string; status: string };
export type Period = { id: number; period_start: string; period_end: string; due_date: string; amount_cents: number; status: string; paid_at: string | null };
export type LeaseSummary = {
  id: string; unit_id: string; tenant_id: string; tenant_name: string; label: string; property_id: string; property_name: string; city: string;
  start_date: string; end_date: string; rent_cents: number; deposit_cents: number; status: string; renewed_from: string | null; signature_ref: string | null;
  deposit_status: string | null; overdue_cents: number; next_due: { id: number; due_date: string; amount_cents: number; status: string } | null;
};
export type LeaseDetail = LeaseSummary & {
  schedule: Period[];
  payments: { id: string; kind: string; amount_cents: number; status: string; provider_ref: string | null; error: string | null; created_at: string }[];
  occupants: { name: string; relation: string }[];
  documents: { id: string; name: string; kind: string; visibility: string }[];
  deposit: { amount_cents: number; status: string; refund_cents: number | null; deductions: { reason: string; amount_cents: number }[] } | null;
};
export type Job = {
  id: string; unit_id: string; label: string; property_name: string; title: string; description: string; category: string; priority: string; status: string;
  reported_by: string; reporter_name: string; assignee_id: string | null; assignee_name: string | null; cost_cents: number | null; resolution: string | null; created_at: string;
};
export type PropertyRow = { id: string; name: string; address: string; city: string; kind: string; units: number; occupied: number; owner_name: string; broker_name: string | null };
export type Indicators = {
  id: string; name: string; city: string; units: number; occupied: number; occupancy_pct: number; rent_roll_cents: number; gross_yield_pct: number;
  net_yield_pct: number; noi_cents: number; valuation_cents: number; cap_rate_pct: number; maintenance_12m_cents: number; maintenance_per_unit_cents: number;
  arrears_total_cents: number; arrears_cents: Record<string, number>;
};
export type Portfolio = {
  totals: Omit<Indicators, "id" | "name" | "city" | "cap_rate_pct" | "maintenance_per_unit_cents"> & { properties: number };
  properties: Indicators[];
  assumptions: { operating_cost_ratio: number; cap_rates: Record<string, number>; default_cap_rate: number };
};
