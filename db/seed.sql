-- Synthetic demo data. Dates are relative to today so the demo always looks current.
INSERT INTO users (id, name, email, phone, role) VALUES
  ('u-olivia', 'Olivia Grant',  'olivia@propertysphere.test', '+1 512 555 0110', 'owner'),
  ('u-marcus', 'Marcus Bell',   'marcus@propertysphere.test', '+1 303 555 0120', 'owner'),
  ('u-priya',  'Priya Shah',    'priya@propertysphere.test',  '+1 512 555 0130', 'broker'),
  ('u-sam',    'Sam Torres',    'sam@propertysphere.test',    '+1 512 555 0140', 'tenant'),
  ('u-nina',   'Nina Alvarez',  'nina@propertysphere.test',   '+1 303 555 0150', 'tenant'),
  ('u-lena',   'Lena Fischer',  'lena@propertysphere.test',   '+1 512 555 0160', 'tenant'),
  ('u-jay',    'Jay Park',      'jay@propertysphere.test',    '+1 512 555 0170', 'tenant'),
  ('u-carlos', 'Carlos Ruiz',   'carlos@propertysphere.test', '+1 512 555 0180', 'facility'),
  ('u-dana',   'Dana Brooks',   'dana@propertysphere.test',   '+1 303 555 0190', 'facility'),
  ('u-admin',  'Aisha Bello',   'aisha@propertysphere.test',  '+1 512 555 0100', 'admin');

INSERT INTO properties (id, owner_id, broker_id, name, address, city, kind, lat, lng, purchase_price_cents) VALUES
  ('P-1', 'u-olivia', 'u-priya', 'Riverside Lofts',      '410 E Riverside Dr',  'Austin', 'apartment', 30.2530, -97.7400, 180000000),
  ('P-2', 'u-olivia', 'u-priya', 'Mueller Row Houses',   '1900 Aldrich St',     'Austin', 'house',     30.2988, -97.7055, 120000000),
  ('P-3', 'u-marcus', 'u-priya', 'Highland Court',       '3300 Tejon St',       'Denver', 'apartment', 39.7627, -105.0100, 150000000),
  ('P-4', 'u-marcus', NULL,      'Cherry Creek Studios', '250 Columbine St',    'Denver', 'studio',    39.7186, -104.9550, 90000000);

INSERT INTO units (id, property_id, label, beds, baths, sqft, rent_cents, deposit_cents) VALUES
  ('U-101', 'P-1', 'Apt 101', 1, 1, 720,  165000, 165000),
  ('U-102', 'P-1', 'Apt 102', 2, 2, 1040, 225000, 225000),
  ('U-201', 'P-1', 'Apt 201', 0, 1, 480,  125000, 125000),
  ('U-2A',  'P-2', 'House A', 3, 2, 1650, 290000, 290000),
  ('U-2B',  'P-2', 'House B', 3, 2, 1600, 285000, 285000),
  ('U-31',  'P-3', 'Unit 1',  1, 1, 760,  170000, 170000),
  ('U-32',  'P-3', 'Unit 2',  2, 1, 980,  230000, 230000),
  ('U-33',  'P-3', 'Unit 3',  2, 2, 1050, 235000, 235000),
  ('U-S1',  'P-4', 'Studio 1', 0, 1, 450, 135000, 135000),
  ('U-S2',  'P-4', 'Studio 2', 0, 1, 470, 140000, 140000);

INSERT INTO listings (id, unit_id, title, description, status, available_from) VALUES
  ('LST-1001', 'U-101', 'Bright 1-bed by Lady Bird Lake',  'Corner unit with big windows, in-unit laundry and a five-minute walk to the trail.', 'live', current_date),
  ('LST-1002', 'U-102', '2-bed with river views',          'Two bedrooms, two baths, balcony over the river.', 'let', current_date),
  ('LST-1003', 'U-201', 'Compact studio downtown',         'Efficient studio with a full kitchen. Bikes welcome.', 'live', current_date),
  ('LST-1004', 'U-2A',  'Family row house in Mueller',     'Three bedrooms, small yard, near the park and farmers market.', 'live', current_date + 14),
  ('LST-1005', 'U-2B',  'Three-bed townhouse, garage',     'Townhouse with garage and rooftop deck.', 'live', current_date + 30),
  ('LST-1006', 'U-31',  'Quiet 1-bed in Highland',         'Hardwood floors, close to cafes on 32nd Ave.', 'let', current_date),
  ('LST-1007', 'U-32',  '2-bed with mountain glimpse',     'Second-floor unit, west facing, off-street parking.', 'live', current_date),
  ('LST-1008', 'U-33',  'Renovated 2-bed, 2-bath',         'New kitchen and baths, storage locker included.', 'live', current_date + 7),
  ('LST-1009', 'U-S1',  'Cherry Creek studio',             'Studio steps from the creek path and shops.', 'live', current_date),
  ('LST-1010', 'U-S2',  'Studio with workspace nook',      'Draft listing: photos pending.', 'draft', current_date + 21);

INSERT INTO listing_events (listing_id, from_status, to_status, actor, note)
SELECT id, NULL, status, 'u-priya', 'seeded' FROM listings;

-- Sam: active lease that started three months ago, current month unpaid.
INSERT INTO leases (id, unit_id, tenant_id, start_date, end_date, rent_cents, deposit_cents, status, signature_ref, signed_at)
VALUES ('L-1001', 'U-102', 'u-sam', (date_trunc('month', current_date) - interval '3 months')::date,
        (date_trunc('month', current_date) + interval '9 months')::date, 225000, 225000, 'active', 'sbx_sig_seed1001', now() - interval '95 days'),
-- Nina: active lease, all paid.
       ('L-1002', 'U-31', 'u-nina', (date_trunc('month', current_date) - interval '6 months')::date,
        (date_trunc('month', current_date) + interval '6 months')::date, 170000, 170000, 'active', 'sbx_sig_seed1002', now() - interval '185 days');

INSERT INTO lease_occupants (lease_id, name, relation) VALUES
  ('L-1001', 'Sam Torres', 'tenant'), ('L-1001', 'Robin Torres', 'partner'), ('L-1002', 'Nina Alvarez', 'tenant');

INSERT INTO rent_schedule (lease_id, period_start, period_end, due_date, amount_cents)
SELECT l.id, m::date, (m + interval '1 month')::date, m::date, l.rent_cents
FROM leases l, generate_series(l.start_date, l.end_date - 1, interval '1 month') m;

UPDATE rent_schedule SET status = 'paid', paid_at = due_date + time '09:00'
WHERE (lease_id = 'L-1001' AND due_date < date_trunc('month', current_date))
   OR (lease_id = 'L-1002' AND due_date <= current_date);
UPDATE rent_schedule SET status = 'overdue' WHERE status = 'due' AND due_date < current_date;

INSERT INTO payments (lease_id, schedule_id, kind, amount_cents, idempotency_key, status, provider_ref, payer_id, created_at)
SELECT lease_id, id, 'rent', amount_cents, 'seed-rent-' || id, 'succeeded', 'sbx_pay_seed' || id,
       CASE lease_id WHEN 'L-1001' THEN 'u-sam' ELSE 'u-nina' END, paid_at
FROM rent_schedule WHERE status = 'paid';
INSERT INTO payments (lease_id, kind, amount_cents, idempotency_key, status, provider_ref, payer_id) VALUES
  ('L-1001', 'deposit', 225000, 'seed-dep-1001', 'succeeded', 'sbx_pay_dep1001', 'u-sam'),
  ('L-1002', 'deposit', 170000, 'seed-dep-1002', 'succeeded', 'sbx_pay_dep1002', 'u-nina');

INSERT INTO deposits (lease_id, amount_cents, status) VALUES ('L-1001', 225000, 'held'), ('L-1002', 170000, 'held');

-- Lena has an open application; Jay is browsing with a question and a viewing request.
INSERT INTO applications (id, listing_id, unit_id, applicant_id, move_in, months, household, monthly_income_cents, note)
VALUES ('APP-1001', 'LST-1001', 'U-101', 'u-lena', (date_trunc('month', current_date) + interval '1 month')::date, 12, 1, 620000,
        'Relocating for a hospital job, no pets.');

INSERT INTO inquiries (id, listing_id, user_id, message) VALUES
  ('INQ-1001', 'LST-1004', 'u-jay', 'Is the yard fenced? We have a small dog.');
INSERT INTO visits (id, listing_id, user_id, slot) VALUES
  ('VIS-1001', 'LST-1004', 'u-jay', date_trunc('day', now()) + interval '3 days 17 hours');

INSERT INTO maintenance_requests (id, unit_id, lease_id, reported_by, title, description, category, priority, status, assignee_id, created_at, updated_at) VALUES
  ('MR-1001', 'U-102', 'L-1001', 'u-sam', 'Kitchen sink leaking', 'Slow drip under the sink, cabinet floor is getting wet.', 'plumbing', 'normal', 'in_progress', 'u-carlos', now() - interval '2 days', now() - interval '1 day'),
  ('MR-1002', 'U-102', 'L-1001', 'u-sam', 'AC not cooling', 'Thermostat set to 70 but the air is warm.', 'heating_cooling', 'urgent', 'open', NULL, now() - interval '3 hours', now() - interval '3 hours');
INSERT INTO maintenance_requests (id, unit_id, lease_id, reported_by, title, description, category, priority, status, assignee_id, cost_cents, resolution, created_at, updated_at, resolved_at) VALUES
  ('MR-1003', 'U-31', 'L-1002', 'u-nina', 'Bathroom fan noisy', 'Fan rattles loudly when switched on.', 'electrical', 'low', 'closed', 'u-dana', 18000, 'Replaced fan motor.', now() - interval '60 days', now() - interval '55 days', now() - interval '56 days');

INSERT INTO documents (property_id, lease_id, name, kind, visibility, mime, size, content, uploaded_by) VALUES
  ('P-1', NULL, 'Riverside Lofts brochure.txt', 'brochure', 'public', 'text/plain', 64,
   convert_to('Riverside Lofts: 3 units, gym, bike storage, river trail access.', 'UTF8'), 'u-priya'),
  ('P-1', 'L-1001', 'Lease L-1001.txt', 'lease', 'parties', 'text/plain', 96,
   convert_to('Residential lease L-1001, Apt 102 Riverside Lofts. Sandbox test signature, not legally binding.', 'UTF8'), 'u-priya'),
  ('P-3', NULL, 'Highland Court inspection.txt', 'inspection', 'staff', 'text/plain', 60,
   convert_to('Annual inspection: smoke alarms ok, boiler serviced, roof ok.', 'UTF8'), 'u-marcus');

INSERT INTO audit_log (entity, entity_id, action, actor, detail) VALUES
  ('lease', 'L-1001', 'seeded', 'u-admin', '{}'), ('lease', 'L-1002', 'seeded', 'u-admin', '{}');
