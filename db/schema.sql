-- PropertySphere schema. Money is integer cents, dates are plain DATEs.
DROP SCHEMA IF EXISTS public CASCADE;
CREATE SCHEMA public;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  phone text,
  role text NOT NULL CHECK (role IN ('owner', 'broker', 'tenant', 'facility', 'admin'))
);

CREATE TABLE properties (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES users(id),
  broker_id text REFERENCES users(id),
  name text NOT NULL,
  address text NOT NULL,
  city text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('apartment', 'house', 'studio')),
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  purchase_price_cents bigint NOT NULL CHECK (purchase_price_cents > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX properties_geo ON properties (lat, lng);
CREATE INDEX properties_owner ON properties (owner_id);

CREATE TABLE units (
  id text PRIMARY KEY,
  property_id text NOT NULL REFERENCES properties(id),
  label text NOT NULL,
  beds int NOT NULL CHECK (beds BETWEEN 0 AND 10),
  baths int NOT NULL CHECK (baths BETWEEN 1 AND 10),
  sqft int NOT NULL CHECK (sqft > 0),
  rent_cents int NOT NULL CHECK (rent_cents > 0),
  deposit_cents int NOT NULL CHECK (deposit_cents >= 0),
  UNIQUE (property_id, label)
);

CREATE SEQUENCE listing_seq START 2001;
CREATE TABLE listings (
  id text PRIMARY KEY DEFAULT 'LST-' || nextval('listing_seq'),
  unit_id text NOT NULL REFERENCES units(id),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('draft', 'live', 'reserved', 'let', 'paused', 'closed')),
  available_from date NOT NULL DEFAULT current_date,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- One open listing per unit; closed listings stay as history.
CREATE UNIQUE INDEX one_open_listing ON listings (unit_id) WHERE status <> 'closed';
CREATE INDEX listings_status ON listings (status);

CREATE TABLE listing_events (
  id bigserial PRIMARY KEY,
  listing_id text NOT NULL REFERENCES listings(id),
  from_status text,
  to_status text NOT NULL,
  actor text REFERENCES users(id),
  note text,
  at timestamptz NOT NULL DEFAULT now()
);

CREATE SEQUENCE inquiry_seq START 2001;
CREATE TABLE inquiries (
  id text PRIMARY KEY DEFAULT 'INQ-' || nextval('inquiry_seq'),
  listing_id text NOT NULL REFERENCES listings(id),
  user_id text NOT NULL REFERENCES users(id),
  message text NOT NULL,
  reply text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE SEQUENCE visit_seq START 2001;
CREATE TABLE visits (
  id text PRIMARY KEY DEFAULT 'VIS-' || nextval('visit_seq'),
  listing_id text NOT NULL REFERENCES listings(id),
  user_id text NOT NULL REFERENCES users(id),
  slot timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'confirmed', 'done', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Two people cannot hold the same viewing slot on one listing.
CREATE UNIQUE INDEX visit_slot_taken ON visits (listing_id, slot) WHERE status IN ('requested', 'confirmed');

CREATE SEQUENCE application_seq START 2001;
CREATE TABLE applications (
  id text PRIMARY KEY DEFAULT 'APP-' || nextval('application_seq'),
  listing_id text NOT NULL REFERENCES listings(id),
  unit_id text NOT NULL REFERENCES units(id),
  applicant_id text NOT NULL REFERENCES users(id),
  move_in date NOT NULL,
  months int NOT NULL CHECK (months BETWEEN 6 AND 24),
  household int NOT NULL CHECK (household BETWEEN 1 AND 10),
  monthly_income_cents int NOT NULL CHECK (monthly_income_cents >= 0),
  note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'approved', 'rejected', 'withdrawn')),
  decided_by text REFERENCES users(id),
  decided_at timestamptz,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- One open application per person per unit.
CREATE UNIQUE INDEX no_duplicate_application ON applications (unit_id, applicant_id) WHERE status = 'submitted';

CREATE SEQUENCE lease_seq START 2001;
CREATE TABLE leases (
  id text PRIMARY KEY DEFAULT 'L-' || nextval('lease_seq'),
  unit_id text NOT NULL REFERENCES units(id),
  application_id text UNIQUE REFERENCES applications(id),
  tenant_id text NOT NULL REFERENCES users(id),
  start_date date NOT NULL,
  end_date date NOT NULL,
  rent_cents int NOT NULL CHECK (rent_cents > 0),
  deposit_cents int NOT NULL CHECK (deposit_cents >= 0),
  status text NOT NULL CHECK (status IN ('pending_signature', 'active', 'ended', 'cancelled')),
  renewed_from text REFERENCES leases(id),
  signature_ref text,
  signed_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date > start_date),
  -- A unit can never hold two live leases whose dates overlap (end date exclusive).
  CONSTRAINT no_overlapping_leases EXCLUDE USING gist (unit_id WITH =, daterange(start_date, end_date, '[)') WITH &&)
    WHERE (status IN ('pending_signature', 'active'))
);
CREATE UNIQUE INDEX one_renewal ON leases (renewed_from) WHERE status IN ('pending_signature', 'active');
CREATE INDEX leases_tenant ON leases (tenant_id);

CREATE TABLE lease_occupants (
  lease_id text NOT NULL REFERENCES leases(id),
  name text NOT NULL,
  relation text NOT NULL,
  PRIMARY KEY (lease_id, name)
);

CREATE TABLE rent_schedule (
  id bigserial PRIMARY KEY,
  lease_id text NOT NULL REFERENCES leases(id),
  period_start date NOT NULL,
  period_end date NOT NULL,
  due_date date NOT NULL,
  amount_cents int NOT NULL CHECK (amount_cents > 0),
  status text NOT NULL DEFAULT 'due' CHECK (status IN ('due', 'overdue', 'paid')),
  paid_at timestamptz,
  UNIQUE (lease_id, period_start),
  CHECK (period_end > period_start)
);
CREATE INDEX rent_due ON rent_schedule (status, due_date);

CREATE SEQUENCE payment_seq START 2001;
CREATE TABLE payments (
  id text PRIMARY KEY DEFAULT 'PAY-' || nextval('payment_seq'),
  lease_id text NOT NULL REFERENCES leases(id),
  schedule_id bigint REFERENCES rent_schedule(id),
  kind text NOT NULL CHECK (kind IN ('rent', 'deposit', 'refund')),
  amount_cents int NOT NULL CHECK (amount_cents >= 0),
  idempotency_key text NOT NULL UNIQUE,
  status text NOT NULL CHECK (status IN ('succeeded', 'failed')),
  provider_ref text,
  error text,
  payer_id text REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
-- A rent period can be paid once.
CREATE UNIQUE INDEX one_payment_per_period ON payments (schedule_id) WHERE status = 'succeeded';

CREATE TABLE deposits (
  id bigserial PRIMARY KEY,
  lease_id text NOT NULL UNIQUE REFERENCES leases(id),
  amount_cents int NOT NULL CHECK (amount_cents >= 0),
  status text NOT NULL CHECK (status IN ('pending', 'held', 'refunded', 'partially_refunded', 'forfeited')),
  deductions jsonb NOT NULL DEFAULT '[]',
  refund_cents int,
  settled_at timestamptz,
  CHECK (refund_cents IS NULL OR refund_cents BETWEEN 0 AND amount_cents)
);

CREATE SEQUENCE maintenance_seq START 2001;
CREATE TABLE maintenance_requests (
  id text PRIMARY KEY DEFAULT 'MR-' || nextval('maintenance_seq'),
  unit_id text NOT NULL REFERENCES units(id),
  lease_id text REFERENCES leases(id),
  reported_by text NOT NULL REFERENCES users(id),
  title text NOT NULL,
  description text NOT NULL,
  category text NOT NULL CHECK (category IN ('plumbing', 'electrical', 'heating_cooling', 'appliance', 'structural', 'other')),
  priority text NOT NULL CHECK (priority IN ('low', 'normal', 'urgent')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'assigned', 'in_progress', 'resolved', 'closed', 'cancelled')),
  assignee_id text REFERENCES users(id),
  cost_cents int CHECK (cost_cents >= 0),
  resolution text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

CREATE TABLE documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id text REFERENCES properties(id),
  lease_id text REFERENCES leases(id),
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('brochure', 'lease', 'inspection', 'invoice', 'id_proof', 'other')),
  visibility text NOT NULL CHECK (visibility IN ('public', 'parties', 'staff')),
  mime text NOT NULL,
  size int NOT NULL,
  content bytea NOT NULL,
  uploaded_by text NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (property_id IS NOT NULL OR lease_id IS NOT NULL)
);

CREATE TABLE document_access_log (
  id bigserial PRIMARY KEY,
  document_id uuid NOT NULL REFERENCES documents(id),
  user_id text REFERENCES users(id),
  allowed boolean NOT NULL,
  reason text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notifications (
  id bigserial PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id),
  channel text NOT NULL DEFAULT 'email' CHECK (channel IN ('email', 'sms')),
  subject text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  entity text NOT NULL,
  entity_id text NOT NULL,
  action text NOT NULL,
  actor text,
  detail jsonb NOT NULL DEFAULT '{}',
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_entity ON audit_log (entity, entity_id);

CREATE FUNCTION audit_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit log is append-only' USING ERRCODE = '42501';
END $$;
CREATE TRIGGER audit_no_change BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_append_only();
