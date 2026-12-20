# PropertySphere

**Live:** https://propertysphere-rho.vercel.app

Property listings, rental lifecycle and facility management in one app. Tenants search homes by location, ask questions, book viewings, apply, sign their lease and pay rent. Owners and brokers run listings, applications, leases and deposits. Facility managers work the repair queue, and admins watch portfolio numbers and incident checks.

## Stack

- Next.js (App Router, TypeScript, Tailwind CSS): the UI and the REST API in route handlers
- PostgreSQL (Neon) through `pg` with plain SQL; `zod` validates every request body and query
- Vitest for the tests

## Run it locally

```bash
npm install
cp .env.example .env.local      # set DATABASE_URL to a Postgres database
npm run db:setup                # creates the schema and loads the demo data
npm run dev                     # http://localhost:3000
```

`npm run db:setup` can be run again at any time to reset the demo data.

## Demo accounts

Open `/login` and pick a person. No password: the chosen user is kept in the browser and sent as the `x-demo-user` header.

| Account | Role | Starts with |
|---|---|---|
| Sam Torres | Tenant | Active lease in Austin, December rent overdue, two repair requests |
| Lena Fischer | Tenant | An application waiting for a decision |
| Jay Park | Tenant | A question and a viewing request on a house |
| Olivia Grant | Owner | Two Austin buildings |
| Marcus Bell | Owner | Two Denver buildings, one tenant (Nina) |
| Priya Shah | Broker | Lets three of the four buildings |
| Carlos Ruiz | Facility manager | One job in progress |
| Aisha Bello | Administrator | Overview, health checks and audit trail |

## A walk through the main journey

1. **Search** (`/`): filter by city and radius, bedrooms and budget. Results are sorted by distance from the city centre.
2. **Jay** opens a listing, asks a question and books a viewing slot.
3. **Priya** (Pipeline) replies, confirms the viewing and approves **Lena**'s application. The unit is now *reserved*, not let, and any competing applications are declined.
4. **Lena** (My home) signs the lease and pays the deposit with a test card. Only now does the lease become active: the listing turns *let* and the rent schedule is created.
5. **Sam** pays his overdue rent and reports an urgent repair. It goes straight to the least busy facility manager.
6. **Carlos** (Jobs) starts and resolves a job, recording the work and its cost. Sam confirms the fix.
7. **Marcus** offers Nina a renewal, or ends her lease and settles the deposit with itemised deductions.
8. **Aisha** (Overview) sees occupancy, yields, arrears ageing, the health checks and the audit trail, and can run the overdue-rent sweep.

## How the rules are enforced

- **No double-booked units.** A Postgres exclusion constraint (`no_overlapping_leases`, `btree_gist` on `daterange(start_date, end_date)`) stops two live leases on a unit from overlapping. Approval also locks the unit row, so two people approving at once get one success and one `409`.
- **A reservation is not a tenancy.** Approval creates a lease in `pending_signature`. It counts as vacant in occupancy, and the tenant only shows as active once they have signed and paid the deposit. Signing, the deposit charge, lease activation, the listing update and the rent schedule all happen in one transaction.
- **Duplicate applications.** A partial unique index allows one open application per person per unit.
- **Rent.** Rent is due on the 1st. The first and last months are pro-rated by day, and amounts are integer cents. Each payment locks its period row, must match the scheduled amount exactly, and carries an `Idempotency-Key`: a repeat with the same key returns the stored result. A partial unique index allows only one successful payment per period. Declined and timed-out attempts are stored as failed payments and charge nothing.
- **Deposits.** A deposit is held at signing and carried over on renewal. It is settled once, after the lease ends, and deductions can never exceed the amount held.
- **Who can do what.** Every sensitive route checks the relationship, not just the role: owners act on their own properties, brokers on the ones assigned to them, tenants on leases they hold, and facility managers on jobs assigned to them.
- **Documents.** Each document is `public`, `parties` (owner, broker, tenant) or `staff`. Every download attempt, allowed or refused, is written to `document_access_log` with the reason.
- **Audit.** State changes are written to `audit_log`, which a trigger keeps append-only.
- **Errors.** One shape everywhere, `{ error: { code, message, details? }, requestId }`, with an `x-request-id` header and a structured JSON log line per request. No stack traces reach the client.

## Integrations (sandbox)

- **Payments:** card charges and refunds with a timeout guard. The "test card" in the UI chooses whether the charge approves, declines or times out.
- **E-signature:** each signature gets an envelope reference and is marked as a test signature, not legally binding. A signed lease also produces a lease document.
- **Object storage:** files are stored in Postgres (`documents.content`), up to 2 MB each, as PDF, PNG, JPEG or text.
- **Notifications:** emails and texts are written to an outbox, which every user can read on their Inbox page.
- **Maps:** each listing links to OpenStreetMap at its coordinates.

## Search and analytics

- **Location search** (`lib/geo.ts`): a bounding box on indexed `(lat, lng)` narrows the rows in SQL, then the exact haversine distance filters and sorts them. `/api/area-stats` returns live supply, median rent and rent per sq ft by bedroom count.
- **Portfolio indicators** (`lib/analytics.ts`):
  - Occupancy counts signed, active leases covering today.
  - Rent roll is active monthly rents × 12, and gross yield is rent roll ÷ purchase price.
  - NOI is rent roll × 0.8 (20% operating costs) minus repair spend over the last 12 months.
  - Net yield is NOI ÷ price, and estimated value is NOI ÷ city cap rate (Austin 5.5%, Denver 5.75%).
  - Arrears are bucketed by 0–30, 31–60, 61–90 and 90+ days late.

  The API response repeats these assumptions.
- **Health checks** (`/api/integrity`):
  - overlapping leases
  - listings whose status disagrees with the leases (incorrect availability)
  - private documents marked public
  - rent periods whose payments don't add up
  - duplicate or orphaned applications
  - leases stuck waiting for a signature
  - failed payments
  - refused document access

## API

- OpenAPI 3.1: `GET /api/openapi` (source in `lib/openapi.ts`)
- Postman collection: `docs/PropertySphere.postman_collection.json` (rebuild with `npm run docs:api`)
- Health: `GET /api/health`

Example:

```bash
curl "localhost:3000/api/listings?city=denver&radius_km=10&sort=price_asc"
curl -X POST localhost:3000/api/rent/pay -H 'x-demo-user: u-sam' -H 'content-type: application/json' \
  -H "Idempotency-Key: $(uuidgen)" -d '{"schedule_id": 4, "amount_cents": 225000}'
```

## Tests

```bash
npm test
```

The tests run against the database in `DATABASE_URL` and reset it before each file. They cover:

| File | Covers |
|---|---|
| `tests/listings.test.ts` | Haversine and bounding-box maths, a small benchmark, search filters and validation, draft visibility, listing transitions, unit validation |
| `tests/applications.test.ts` | Inquiries, viewing slot clashes, duplicate applications, move-in rules, concurrent approvals, auto-declining competitors, pending ≠ tenancy |
| `tests/leases.test.ts` | Pro-rated schedules, the overlap constraint, a declined deposit changing nothing, signing and replays, exact-amount rent with concurrent payers, timeouts, renewals, cancellation, ending a lease, deposit deductions, the overdue sweep |
| `tests/maintenance-docs.test.ts` | Who may report, urgent auto-assignment, every status step and who may take it, document visibility, the access log, upload checks |
| `tests/ops.test.ts` | Analytics maths on fixed input, role scoping, detecting each drill incident, the append-only audit log, health |
| `tests/openapi.test.ts` | Every route and method is in the spec |

## Project layout

```
app/                 pages (one folder per screen) and app/api route handlers
components/          shell, dialogs and small UI pieces
lib/                 business logic: access, lifecycle, leases, rent, maintenance, documents, geo, analytics, ops, sandbox
db/schema.sql        tables, constraints, indexes, audit trigger
db/seed.sql          demo data (dates relative to today)
scripts/             db setup and Postman export
tests/               vitest suites
```
