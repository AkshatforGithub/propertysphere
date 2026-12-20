/** OpenAPI 3.1 description of the PropertySphere API. Served at /api/openapi. */
const err = { $ref: "#/components/responses/Error" };
const user = (example: string) => ({ name: "x-demo-user", in: "header", required: true, schema: { type: "string", example }, description: "Demo user id: u-sam, u-nina, u-lena, u-jay (tenants), u-olivia, u-marcus (owners), u-priya (broker), u-carlos, u-dana (facility), u-admin" });
const optUser = { ...user("u-lena"), required: false };
const idem = { name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 8 }, description: "Same key replays the stored result instead of charging twice. May also be sent as `idempotency_key` in the body." };
const id = (what: string, example: string) => ({ name: "id", in: "path", required: true, schema: { type: "string", example }, description: `${what} id` });
const q = (name: string, schema: object, description?: string) => ({ name, in: "query", required: false, schema, ...(description ? { description } : {}) });
const ok = (description: string, schema: object = { type: "object" }) => ({ description, content: { "application/json": { schema } } });
const body = (schema: object) => ({ required: true, content: { "application/json": { schema } } });
const obj = (required: string[], properties: Record<string, object>) => ({ type: "object", required, properties });
const cents = { type: "integer", minimum: 0, description: "Integer cents" };
const date = { type: "string", format: "date", example: "2027-01-01" };
const simulate = { type: "string", enum: ["ok", "fail", "timeout"], description: "Sandbox provider outcome" };
const str = { type: "string" };
const int = { type: "integer" };

export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "PropertySphere API",
    version: "1.0.0",
    description:
      "Listings, location search, inquiries, viewings, applications, leases, rent, deposits, maintenance and documents. " +
      "Money is integer cents. Errors share one shape: `{ error: { code, message, details? }, requestId }`; every response carries `x-request-id`. " +
      "Identity is the `x-demo-user` header (demo accounts). Approval only reserves a unit: a lease becomes a tenancy when the tenant signs and pays the deposit.",
  },
  servers: [{ url: "/" }],
  tags: [{ name: "Search" }, { name: "Properties" }, { name: "Prospects" }, { name: "Applications" }, { name: "Leases" }, { name: "Rent" }, { name: "Maintenance" }, { name: "Documents" }, { name: "Operations" }],
  paths: {
    "/api/listings": {
      get: {
        tags: ["Search"], summary: "Search live listings by location, size and price",
        description: "Bounding-box prefilter in SQL, then exact haversine distance. Give `city` (Austin, Denver) or `lat`+`lng` for a radius search.",
        parameters: [q("city", str), q("lat", { type: "number" }), q("lng", { type: "number" }), q("radius_km", { type: "number", default: 25, maximum: 200 }), q("beds", int, "Minimum bedrooms"),
          q("min_rent", int, "Whole dollars"), q("max_rent", int, "Whole dollars"), q("sort", { type: "string", enum: ["distance", "price_asc", "price_desc", "newest"] }), q("limit", { type: "integer", maximum: 50 }), q("offset", int)],
        responses: { 200: ok("Page of listings with distance_km"), 400: err },
      },
      post: { tags: ["Properties"], summary: "Create a draft listing for a unit you manage", parameters: [user("u-olivia")], requestBody: body(obj(["unit_id", "title"], { unit_id: str, title: str, description: str, available_from: date })), responses: { 201: ok("Listing"), 403: err, 409: ok("listing_exists") } },
    },
    "/api/listings/{id}": { get: { tags: ["Search"], summary: "Listing details (drafts only for managers); includes the caller's own inquiries, viewings and application", parameters: [optUser, id("Listing", "LST-1001")], responses: { 200: ok("Listing"), 404: err } } },
    "/api/listings/{id}/status": { post: { tags: ["Properties"], summary: "Publish, pause or close a listing (reserved/let only come from the lease workflow)", parameters: [user("u-marcus"), id("Listing", "LST-1010")], requestBody: body(obj(["status"], { status: { type: "string", enum: ["live", "paused", "closed"] }, note: str })), responses: { 200: ok("Status"), 403: err, 409: ok("invalid_transition, unit_not_available") } } },
    "/api/area-stats": { get: { tags: ["Search"], summary: "Area analytics: live supply, median rent and rent per sq ft by bedrooms", parameters: [q("city", str), q("lat", { type: "number" }), q("lng", { type: "number" }), q("radius_km", { type: "number" })], responses: { 200: ok("Stats") } } },
    "/api/properties": {
      get: { tags: ["Properties"], summary: "Properties you manage (owner: own, broker: assigned, admin: all)", parameters: [user("u-olivia")], responses: { 200: ok("Properties"), 403: err } },
      post: { tags: ["Properties"], summary: "Add a property (owner or admin)", parameters: [user("u-olivia")], requestBody: body(obj(["name", "address", "city", "kind", "lat", "lng", "purchase_price_cents"], { name: str, address: str, city: str, kind: { type: "string", enum: ["apartment", "house", "studio"] }, lat: { type: "number" }, lng: { type: "number" }, purchase_price_cents: cents, broker_id: str })), responses: { 201: ok("Property"), 400: err, 403: err } },
    },
    "/api/properties/{id}": { get: { tags: ["Properties"], summary: "Property with units, open listing and current lease per unit", parameters: [user("u-olivia"), id("Property", "P-1")], responses: { 200: ok("Property"), 403: err, 404: err } } },
    "/api/properties/{id}/units": { post: { tags: ["Properties"], summary: "Add a unit (deposit at most three months' rent)", parameters: [user("u-olivia"), id("Property", "P-1")], requestBody: body(obj(["label", "beds", "baths", "sqft", "rent_cents", "deposit_cents"], { label: str, beds: int, baths: int, sqft: int, rent_cents: cents, deposit_cents: cents })), responses: { 201: ok("Unit"), 400: err, 403: err } } },
    "/api/inquiries": {
      get: { tags: ["Prospects"], summary: "Your inquiries (tenant) or those on listings you manage", parameters: [user("u-priya")], responses: { 200: ok("Inquiries") } },
      post: { tags: ["Prospects"], summary: "Ask about a listing (tenants)", parameters: [user("u-jay")], requestBody: body(obj(["listing_id", "message"], { listing_id: str, message: str })), responses: { 201: ok("Inquiry"), 403: err, 409: ok("listing_closed") } },
    },
    "/api/inquiries/{id}/reply": { post: { tags: ["Prospects"], summary: "Reply to an inquiry (property managers)", parameters: [user("u-priya"), id("Inquiry", "INQ-1001")], requestBody: body(obj(["reply"], { reply: str })), responses: { 200: ok("Inquiry"), 403: err } } },
    "/api/visits": {
      get: { tags: ["Prospects"], summary: "Viewings: your own, or on listings you manage", parameters: [user("u-priya")], responses: { 200: ok("Visits") } },
      post: { tags: ["Prospects"], summary: "Request a viewing slot (future, ≤60 days, on the hour/half hour; one booking per slot)", parameters: [user("u-jay")], requestBody: body(obj(["listing_id", "slot"], { listing_id: str, slot: { type: "string", format: "date-time" } })), responses: { 201: ok("Visit"), 409: ok("slot_taken, listing_closed"), 422: ok("slot_in_past, slot_too_far, slot_not_aligned") } },
    },
    "/api/visits/{id}": { post: { tags: ["Prospects"], summary: "Confirm, complete or cancel a viewing", parameters: [user("u-priya"), id("Visit", "VIS-1001")], requestBody: body(obj(["status"], { status: { type: "string", enum: ["confirmed", "done", "cancelled"] } })), responses: { 200: ok("Visit"), 403: err, 409: err } } },
    "/api/applications": {
      get: { tags: ["Applications"], summary: "Your applications, or those for units you manage (with income-to-rent ratio)", parameters: [user("u-priya")], responses: { 200: ok("Applications") } },
      post: { tags: ["Applications"], summary: "Apply for a live listing (one open application per person and unit)", parameters: [user("u-jay")], requestBody: body(obj(["listing_id", "move_in", "months", "household", "monthly_income_cents"], { listing_id: str, move_in: date, months: { type: "integer", minimum: 6, maximum: 24 }, household: int, monthly_income_cents: cents, note: str })), responses: { 201: ok("Application"), 409: ok("duplicate_application, listing_closed"), 422: ok("move_in_past, move_in_too_early") } },
    },
    "/api/applications/{id}/decision": {
      post: {
        tags: ["Applications"], summary: "Approve or reject",
        description: "Approval locks the unit, creates a `pending_signature` lease and a pending deposit, rejects competing applications with overlapping dates and marks the listing `reserved`. A unit with an overlapping lease returns 409 lease_overlap.",
        parameters: [user("u-priya"), id("Application", "APP-1001")], requestBody: body(obj(["decision"], { decision: { type: "string", enum: ["approve", "reject"] }, reason: str })),
        responses: { 200: ok("Application and lease"), 403: err, 409: ok("lease_overlap, invalid_transition"), 422: ok("reason_required") },
      },
    },
    "/api/applications/{id}/withdraw": { post: { tags: ["Applications"], summary: "Withdraw your open application", parameters: [user("u-lena"), id("Application", "APP-1001")], responses: { 200: ok("Application"), 409: err } } },
    "/api/leases": { get: { tags: ["Leases"], summary: "Leases you hold (tenant) or manage, with overdue total and next payment", parameters: [user("u-sam")], responses: { 200: ok("Leases") } } },
    "/api/leases/{id}": { get: { tags: ["Leases"], summary: "Lease with rent schedule, payments, occupants, documents and deposit", parameters: [user("u-sam"), id("Lease", "L-1001")], responses: { 200: ok("Lease"), 403: err, 404: err } } },
    "/api/leases/{id}/sign": {
      post: {
        tags: ["Leases"], summary: "Sign a pending lease (sandbox e-signature, not binding) and pay the deposit",
        description: "One transaction: signature, deposit charge (renewals carry the held deposit over), lease → active, listing → let, rent schedule. A declined (402) or timed-out (504) charge changes nothing. The same key replays (200).",
        parameters: [user("u-lena"), id("Lease", "L-2001"), idem], requestBody: body({ type: "object", properties: { simulate, occupants: { type: "array", items: obj(["name", "relation"], { name: str, relation: str }) } } }),
        responses: { 201: ok("Signed"), 200: ok("Replay"), 402: err, 403: err, 409: ok("invalid_transition, lease_expired, key_reused"), 504: err },
      },
    },
    "/api/leases/{id}/cancel": { post: { tags: ["Leases"], summary: "Cancel an unsigned lease and release the unit", parameters: [user("u-priya"), id("Lease", "L-2001")], requestBody: body(obj(["reason"], { reason: str })), responses: { 200: ok("Cancelled"), 409: err } } },
    "/api/leases/{id}/renew": { post: { tags: ["Leases"], summary: "Offer a renewal starting on the end date (rent rise ≤10%, one at a time)", parameters: [user("u-priya"), id("Lease", "L-1001")], requestBody: body(obj(["months"], { months: int, rent_cents: cents })), responses: { 200: ok("Pending renewal lease"), 409: ok("renewal_exists, invalid_transition"), 422: ok("rent_increase_too_high") } } },
    "/api/leases/{id}/end": { post: { tags: ["Leases"], summary: "End an active lease; drops unbilled periods and relists the unit", parameters: [user("u-marcus"), id("Lease", "L-1002")], requestBody: body({ type: "object", properties: { end_date: date, reason: str } }), responses: { 200: ok("Ended"), 409: err, 422: ok("bad_end_date") } } },
    "/api/leases/{id}/deposit": { post: { tags: ["Leases"], summary: "Settle the deposit of an ended lease with itemised deductions (≤ held)", parameters: [user("u-marcus"), id("Lease", "L-1002")], requestBody: body({ type: "object", properties: { deductions: { type: "array", items: obj(["reason", "amount_cents"], { reason: str, amount_cents: cents }) }, simulate } }), responses: { 200: ok("Settlement"), 409: ok("lease_not_ended, already_settled"), 422: ok("deductions_exceed_deposit") } } },
    "/api/rent/pay": {
      post: {
        tags: ["Rent"], summary: "Pay one rent period",
        description: "The period row is locked; the amount must equal the schedule exactly (422 amount_mismatch); a period is paid once (409 already_paid); the same key replays (200). Failed attempts are stored as failed payments.",
        parameters: [user("u-sam"), idem], requestBody: body(obj(["schedule_id", "amount_cents"], { schedule_id: int, amount_cents: cents, simulate })),
        responses: { 201: ok("Paid"), 200: ok("Replay"), 402: err, 403: err, 409: err, 422: err, 504: err },
      },
    },
    "/api/rent/mark-overdue": { post: { tags: ["Rent"], summary: "Flip unpaid past-due periods to overdue and queue reminders (single statement, idempotent)", parameters: [user("u-admin")], responses: { 200: ok("Count", obj([], { marked_overdue: int })) } } },
    "/api/maintenance": {
      get: { tags: ["Maintenance"], summary: "Requests: own (tenant), managed (owner/broker), all (facility/admin); urgent first", parameters: [user("u-carlos")], responses: { 200: ok("Requests") } },
      post: { tags: ["Maintenance"], summary: "Report an issue (tenants only for the home they rent); urgent ones auto-assign to the least-loaded facility manager", parameters: [user("u-sam")], requestBody: body(obj(["unit_id", "title", "description", "category"], { unit_id: str, title: str, description: str, category: { type: "string", enum: ["plumbing", "electrical", "heating_cooling", "appliance", "structural", "other"] }, priority: { type: "string", enum: ["low", "normal", "urgent"] } })), responses: { 201: ok("Request"), 403: err } },
    },
    "/api/maintenance/{id}": { post: { tags: ["Maintenance"], summary: "Assign, start, resolve (with cost), close or cancel", parameters: [user("u-carlos"), id("Request", "MR-1001")], requestBody: body(obj(["status"], { status: { type: "string", enum: ["assigned", "in_progress", "resolved", "closed", "cancelled"] }, assignee_id: str, cost_cents: cents, resolution: str })), responses: { 200: ok("Request"), 403: err, 409: ok("invalid_transition"), 422: ok("resolution_required, bad_assignee") } } },
    "/api/documents": {
      get: { tags: ["Documents"], summary: "Documents of a property or lease that the caller may open", parameters: [optUser, q("property_id", str), q("lease_id", str)], responses: { 200: ok("Documents") } },
      post: { tags: ["Documents"], summary: "Upload (PDF/PNG/JPEG/text, ≤2 MB) to a property or lease", parameters: [user("u-olivia")], requestBody: { required: true, content: { "multipart/form-data": { schema: obj(["file", "kind", "visibility"], { file: { type: "string", format: "binary" }, kind: str, visibility: { type: "string", enum: ["public", "parties", "staff"] }, property_id: str, lease_id: str }) } } }, responses: { 201: ok("Document"), 403: err, 413: err, 415: err } },
    },
    "/api/documents/{id}": { get: { tags: ["Documents"], summary: "Download; every attempt is logged with the reason", parameters: [optUser, { ...id("Document", "uuid"), schema: { type: "string", format: "uuid" } }], responses: { 200: { description: "File bytes" }, 403: err, 404: err } } },
    "/api/me": { get: { tags: ["Operations"], summary: "Current user; tenants get tenancy = active only with a signed, running lease", parameters: [user("u-lena")], responses: { 200: ok("User"), 401: err } } },
    "/api/analytics": { get: { tags: ["Operations"], summary: "Occupancy, yields, NOI, valuation, arrears ageing and repair cost, with assumptions", parameters: [user("u-olivia")], responses: { 200: ok("Portfolio") } } },
    "/api/integrity": { get: { tags: ["Operations"], summary: "Incident checks: overlaps, availability, exposure, payment mismatch, duplicates, stuck leases, failures, denied access", parameters: [user("u-admin")], responses: { 200: ok("Findings") } } },
    "/api/audit": { get: { tags: ["Operations"], summary: "Append-only audit trail (paginated)", parameters: [user("u-admin"), q("entity", str), q("entity_id", str), q("limit", { type: "integer", maximum: 200 }), q("offset", int)], responses: { 200: ok("Page"), 400: err } } },
    "/api/notifications": { get: { tags: ["Operations"], summary: "Email/SMS sandbox outbox (own; admin sees all)", parameters: [user("u-sam")], responses: { 200: ok("Messages") } } },
    "/api/health": { get: { tags: ["Operations"], summary: "Health and database check", responses: { 200: ok("Healthy"), 503: ok("Database unreachable") } } },
    "/api/openapi": { get: { tags: ["Operations"], summary: "This document", responses: { 200: ok("OpenAPI 3.1") } } },
  },
  components: {
    responses: {
      Error: ok("Error", obj([], { error: obj([], { code: str, message: str, details: {} }), requestId: str })),
    },
  },
} as const;
