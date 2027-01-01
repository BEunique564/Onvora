# API Reference

- **Base URL (local):** `http://127.0.0.1:8000`
- **API prefix:** `/api/v1` (the web app exposes it on its own origin via `/api/v1/...` rewrite)
- **Interactive documentation:** `GET /api/docs` (Swagger UI), `GET /api/redoc`, `GET /api/openapi.json`
- **Content type:** `application/json` (uploads use `multipart/form-data`)

This document is the human guide to the API surface. Exhaustive request/response schemas live in the
OpenAPI document served by the running API.

## 1. Conventions

### Error envelope

Every failure (validation, business rule, auth, unexpected) uses the same shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some fields need attention. Please review the highlighted inputs.",
    "details": {
      "fields": [{ "field": "email", "message": "value is not a valid email address", "type": "value_error" }]
    }
  },
  "request_id": "0f1c2f7b9d3e4a5c8b1a..."
}
```

- `error.details.fields[]` is present for `VALIDATION_ERROR` and field-specific business errors; the web
  forms map each `field` back to the matching input.
- Common codes: `VALIDATION_ERROR` (422), `UNAUTHENTICATED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404),
  `CONFLICT` (409), `RATE_LIMITED` (429, includes `Retry-After`), `CSRF_FAILED` (403),
  `QUOTE_TOTAL_MISMATCH` (422), `REQUEST_NOT_OPEN` / deadline codes, `INTERNAL_ERROR` (500).
- Every response carries `X-Request-ID`; API responses are sent with `Cache-Control: no-store`.
- 404 is returned instead of 403 when a resource belongs to another tenant, so existence is not leaked.

### Authentication

Two equivalent transports for the access token:

1. **Cookie (browser):** `onvora_access` HttpOnly, `SameSite=Lax`, `Secure` in production, 30-minute TTL.
   The refresh token `onvora_refresh` is HttpOnly, scoped to `/api/v1/auth`, 14-day TTL.
2. **Bearer (API clients):** `Authorization: Bearer <access_token>` using the `access_token` returned by
   `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/otp/verify` or
   `POST /auth/google`.

**Passwordless options.** Email OTP codes are 6 digits, hashed at rest, single-use, expire in 10 minutes
and allow 5 attempts. `POST /auth/otp/request` creates a challenge for `purpose: "login"` (existing
account) or `purpose: "signup"` (requires `account_type`, `full_name`, `phone`). In local development
with `EMAIL_BACKEND=noop`, and on demo deployments with `OTP_DEMO_MODE=true` for `@demo.onvora.app`
addresses only, the response includes `demo_code` so the flow can be exercised without an inbox. With
`EMAIL_BACKEND=resend|smtp`, the code is emailed instead. **Google sign-in** posts the Google Identity
Services `credential` (ID token) to `POST /auth/google`; the API verifies the token with Google,
requires a verified email and links the Google subject to an existing email or creates a new account
with the supplied `account_type` (`buyer` default, or `vendor`).

Refresh tokens are opaque, stored hashed, **rotated on every refresh**. Reuse of an already-rotated
token revokes the entire token family (replay detection). Changing a password increments
`users.token_version`, invalidating existing access tokens.

**CSRF:** when a request authenticates via cookie and uses a non-GET method, `Origin` (or `Referer`)
must match an allowed web origin (`CORS_ORIGINS` / `FRONTEND_URL`). Otherwise `403 CSRF_FAILED`.
Bearer-only requests are exempt. Local examples must send `Origin: http://localhost:3000`.

### Pagination and filtering

List endpoints return `{ "items": [...], ... }` plus totals/metadata where relevant. Admin lists
(`/admin/audit`, `/admin/users`, `/admin/verifications`, `/admin/finance`, `/admin/disputes`) and
document/notification lists accept `page` and `page_size` query parameters (defaults 1 and 20/50,
bounded server-side). Search-style endpoints accept domain filters documented in OpenAPI (for example
`/vendors?category_id=&state=&q=&page=`).

### Idempotency

`POST /requests` and `POST /opportunities/{request_id}/quotes` accept `Idempotency-Key`. The first
response is stored per user+scope+key for 24 hours; identical replays return the stored response
(`Idempotency-Replayed: true`), and reusing a key with a different body returns `409`.

### Uploads

Multipart field name is `file`. Allowed formats: `pdf`, `jpg`, `jpeg`, `png`, `docx`, `xlsx`
(validated by extension, MIME type, magic bytes and ZIP structure for Office files); default max
10 MB (`MAX_UPLOAD_BYTES`). Upload responses return document metadata (`id`, `filename`, `content_type`,
`size_bytes`, `sha256`).

### Signed file links

Flow for authorised parties:

1. `GET /api/v1/documents/{document_id}/link` → `{ url, expires_at, ... }` (checks domain access).
2. `GET <url>` (i.e. `/api/v1/files/{document_id}/download?token=...`) streams the file. The token is
   HMAC-signed with document id, nonce and expiry (default 300 s) and needs no session. Responses set
   `Content-Disposition: attachment` and `Content-Security-Policy: sandbox`.

Admin verification documents use `GET /api/v1/admin/verifications/{verification_id}/document`, which
returns `{ document_id, filename, content_type, size_bytes, sha256, url, expires_at }`; use `url`
directly.

## 2. Endpoint catalogue

`AUTH` = required authentication; `PUBLIC` = anonymous allowed; `OPT` = optional auth (more data when
signed in); `ADMIN` = admin account with required scope.

### Health and meta

| Method | Path | Access | Summary |
| --- | --- | --- | --- |
| GET | `/health` | PUBLIC | Liveness: `{status:"ok", service, version, time}` |
| GET | `/health/ready` | PUBLIC | Readiness: checks DB `SELECT 1`; 503 when unreachable |
| GET | `/api/v1/meta/categories` | PUBLIC | 16 seeded categories with spec templates |
| GET | `/api/v1/meta/states` | PUBLIC | Indian states/UTs: `{items:[{name, code}], gst_state_codes}` |
| GET | `/api/v1/meta/config` | PUBLIC | Public config: upload limits, allowed MIME types, `google_enabled`, `google_client_id`, `otp_enabled`, `otp_demo_mode` |
| GET | `/api/v1/meta/landing` | PUBLIC | Live landing statistics from real records (no invented metrics) |

### Auth (`/api/v1/auth`)

| Method | Path | Access | Summary |
| --- | --- | --- | --- |
| POST | `/auth/register` | PUBLIC | Register buyer/vendor (`email`, `password`, `full_name`, `phone`, `account_type`). Sets cookies and returns session |
| POST | `/auth/login` | PUBLIC | Email + password login; rate limited per IP and email |
| POST | `/auth/otp/request` | PUBLIC | Request a 6-digit email OTP for login or sign-up; returns `delivery` and `demo_code` only in dev/demo mode |
| POST | `/auth/otp/verify` | PUBLIC | Verify `{email, code}`; sets auth cookies, returns the session payload. Signs in or creates the account |
| POST | `/auth/google` | PUBLIC | Verify a Google ID token `{credential, account_type}`; links/creates the user and sets auth cookies |
| POST | `/auth/refresh` | refresh cookie | Rotate refresh token and issue a new access token |
| POST | `/auth/logout` | AUTH | Revoke current refresh token and clear cookies |
| GET | `/auth/me` | AUTH | Current user, account type, membership summary, permissions, onboarding state |
| PATCH | `/auth/me` | AUTH | Update full name / phone |
| POST | `/auth/me/password` | AUTH | Change password (verifies current); bumps `token_version` |
| POST | `/auth/invitations/{token}/accept` | AUTH | Accept an organisation invitation; creates/updates membership |

Registration/login response shape (abridged):

```json
{
  "access_token": "eyJ...",
  "token_type": "bearer",
  "expires_in": 1800,
  "user": { "id": "...", "email": "buyer@demo.onvora.app", "account_type": "buyer", "...": "..." }
}
```

### Organisations (`/api/v1/organisations`, buyer)

| Method | Path | Access | Summary |
| --- | --- | --- | --- |
| POST | `/organisations` | buyer, no org | Create buyer organisation (onboarding) |
| GET | `/organisations/me` | buyer member | Organisation profile |
| PATCH | `/organisations/me` | org_admin | Update profile / addresses / categories |
| GET | `/organisations/me/members` | buyer member | List members |
| POST | `/organisations/me/invitations` | org_admin | Invite member by email + role |
| DELETE | `/organisations/me/invitations/{invitation_id}` | org_admin | Revoke pending invitation |
| PATCH | `/organisations/me/members/{member_id}` | org_admin | Change member role |
| DELETE | `/organisations/me/members/{member_id}` | org_admin | Remove member |

### Vendors (`/api/v1/vendors`)

| Method | Path | Access | Summary |
| --- | --- | --- | --- |
| GET | `/vendors` | OPT | Public directory (only verified/public profiles; contact details visible only to authenticated buyers) |
| GET | `/vendors/{vendor_id}` | OPT | Public vendor profile; contact stripped for anonymous visitors |
| GET | `/vendors/{vendor_id}/reviews` | OPT | Reviews from completed orders only |
| POST | `/vendors/onboard` | vendor, no vendor | Create vendor profile (onboarding) |
| GET | `/vendors/me` | vendor | Own profile + rating summary + locations |
| PATCH | `/vendors/me` | vendor | Update profile, categories, locations, capabilities |
| GET | `/vendors/me/catalogue` | vendor | List own catalogue items |
| POST | `/vendors/me/catalogue` | vendor | Create catalogue item (product/service, pricing, specs) |
| PATCH | `/vendors/me/catalogue/{item_id}` | vendor | Update catalogue item |
| DELETE | `/vendors/me/catalogue/{item_id}` | vendor | Delete catalogue item |
| GET | `/vendors/me/verifications` | vendor | Verification submissions and statuses |
| POST | `/vendors/me/verifications` | vendor | Submit verification with document upload |
| GET | `/vendors/saved` | buyer | Saved/shortlisted vendors |
| POST | `/vendors/{vendor_id}/save` | buyer | Save vendor |
| DELETE | `/vendors/{vendor_id}/save` | buyer | Remove saved vendor |

### Requests (`/api/v1/requests`, buyer)

| Method | Path | Access | Summary |
| --- | --- | --- | --- |
| GET | `/requests` | buyer member | List organisation requests (filters: status, category, search, pagination) |
| POST | `/requests` | buyer member | Create draft request; supports `Idempotency-Key` |
| GET | `/requests/{request_id}` | buyer member | Detail incl. specs, attachments, invitations, quotes (when published), award summary |
| PATCH | `/requests/{request_id}` | buyer member | Update draft (guards on published/closed fields) |
| DELETE | `/requests/{request_id}` | buyer member | Delete draft |
| POST | `/requests/{request_id}/publish` | buyer member | Validate completeness, set `open`, publish timestamp, compute matches |
| POST | `/requests/{request_id}/close` | buyer member | Close bidding → `under_review` |
| POST | `/requests/{request_id}/cancel` | buyer member | Cancel a non-awarded request (reason required) |
| POST | `/requests/{request_id}/invitations` | buyer member | Invite vendors (direct invitations) |
| POST | `/requests/{request_id}/attachments` | buyer member | Upload attachment (multipart `file`) |
| DELETE | `/requests/{request_id}/attachments/{document_id}` | buyer member | Remove attachment |
| GET | `/requests/{request_id}/matches` | buyer member | Ranked vendor matches with explainable factor breakdown |
| GET | `/requests/{request_id}/quotes` | buyer member | Quotes received for this request |
| GET | `/requests/{request_id}/bid-insights` | buyer member | Deterministic bidding intelligence from received bids only: lowest/highest/average, spread, negotiation room, budget and deadline signals, recommended next action (not a market estimate) |
| GET | `/requests/{request_id}/comparison` | buyer member | Side-by-side comparison + deterministic AI analysis |
| GET | `/requests/{request_id}/quotes/{quotation_id}/versions` | buyer member | Immutable version history |
| POST | `/requests/{request_id}/award` | org_admin | Award a quotation: creates PO, contract v1 + default milestone atomically |

Publishing validates the request has title, category, quantity, delivery location and quotation
deadline in the future. Deadline expiry is applied lazily on reads and on every quote attempt.

### Opportunities and quotations (vendor)

| Method | Path | Access | Summary |
| --- | --- | --- | --- |
| GET | `/opportunities` | vendor | Discover open requests: public in vendor categories + invited; filters and pagination |
| GET | `/opportunities/{request_id}` | vendor | Opportunity detail; access only if public/relevant or invited |
| POST | `/opportunities/{request_id}/invitation/accept` | invited vendor | Accept invitation |
| POST | `/opportunities/{request_id}/invitation/decline` | invited vendor | Decline invitation |
| POST | `/opportunities/{request_id}/quotes` | vendor | Submit quotation while request `open` and before deadline; `Idempotency-Key` supported |
| GET | `/quotations` | vendor | List own quotations (filters: status, request) |
| GET | `/quotations/{quotation_id}` | vendor or buyer party | Quotation detail with line items, versions summary, negotiation state, capabilities |
| GET | `/quotations/{quotation_id}/versions` | vendor or buyer party | Version history snapshots |
| POST | `/quotations/{quotation_id}/revise` | vendor | Submit revised quotation (new version; only while request open & before deadline) |
| POST | `/quotations/{quotation_id}/withdraw` | vendor | Withdraw quotation (reason) |
| POST | `/quotations/{quotation_id}/attachments` | vendor | Upload supporting document |
| DELETE | `/quotations/{quotation_id}/attachments/{document_id}` | vendor | Remove attachment |
| GET | `/quotations/{quotation_id}/negotiation` | buyer/vendor party | Thread + counter-offers |
| POST | `/quotations/{quotation_id}/messages` | buyer/vendor party | Send message / clarification / response |
| POST | `/quotations/{quotation_id}/counter-offers` | buyer/vendor party | Propose counter-offer (`proposed_subtotal` or terms) |
| POST | `/quotations/counter-offers/{counter_offer_id}/accept` | counterparty | Accept; creates new quotation version (`negotiated_adjustment`) |
| POST | `/quotations/counter-offers/{counter_offer_id}/decline` | counterparty | Decline counter-offer |
| POST | `/quotations/counter-offers/{counter_offer_id}/withdraw` | proposer | Withdraw counter-offer |

Quotation request body (key fields):

```json
{
  "items": [
    { "description": "Ergonomic mesh chair", "unit": "piece", "quantity": "40", "unit_price": "11500.00" }
  ],
  "tax_rate": "18",
  "transport_amount": "15000.00",
  "installation_amount": "0",
  "other_charges_amount": "0",
  "delivery_days": 21,
  "warranty_months": 24,
  "payment_terms": "30% advance, 70% on delivery",
  "validity_until": "2027-02-15T00:00:00Z",
  "technical_proposal": "...",
  "spec_compliance": [{ "name": "Material", "status": "complies", "note": "..." }]
}
```

Money values may be sent as strings or numbers; totals are **always** computed server-side as
`items_subtotal + negotiated_adjustment + transport + installation + other + tax`. Optional client
totals, if provided, are verified and a mismatch fails with `QUOTE_TOTAL_MISMATCH`.

### Orders, contracts, milestones, invoices, payments, reviews, disputes

| Method | Path | Access | Summary |
| --- | --- | --- | --- |
| GET | `/orders` | buyer member / vendor | List purchase orders for the signed-in buyer org or vendor (filters: status, search) |
| GET | `/orders/{po_id}` | buyer member / vendor party | Order detail: PO, contract (+versions), milestones, invoice, payments, review, disputes, capability flags |
| POST | `/orders/{po_id}/acknowledge` | vendor | Acknowledge issued PO → `acknowledged` |
| POST | `/orders/{po_id}/milestones` | vendor | Add delivery milestone |
| POST | `/milestones/{milestone_id}/update` | vendor | Update status `pending → in_progress → completed` with notes |
| POST | `/milestones/{milestone_id}/confirm` | buyer org_admin | Confirm completed milestone; when all confirmed, PO + contract → `completed` |
| POST | `/contracts/{contract_id}/sign` | buyer org_admin / vendor | Buyer signs (`signed_buyer`), vendor signs (`active` when buyer already signed) |
| POST | `/orders/{po_id}/invoices` | vendor | Raise invoice (PO acknowledged/completed; due date not in past; one per PO) |
| GET | `/invoices` | buyer member / vendor | List invoices for the party |
| POST | `/invoices/{invoice_id}/payments` | buyer org_admin | Record payment (`amount`, `method`, `reference`, `notes`); ≤ outstanding balance |
| POST | `/payments/{payment_id}/confirm` | vendor | Confirm a recorded payment |
| POST | `/orders/{po_id}/review` | buyer org_admin | Review a completed PO once (rating 1–5, title, comment) |
| GET | `/disputes` | buyer member / vendor | List disputes for the party |
| POST | `/disputes` | buyer org_admin / vendor | Raise dispute for a PO (one active per PO) |
| GET | `/disputes/{dispute_id}` | buyer member / vendor party | Dispute detail |
| POST | `/disputes/{dispute_id}/withdraw` | raiser party | Withdraw while `open` or `under_review` |

Contract signing requires `contract_version` and explicit acceptance of the legal disclaimer.
Invoices move to `partially_paid` while any recorded/confirmed payment exists, and `paid` once
**confirmed** payments cover the total. `balance_due` counts both recorded and confirmed payments.

### Notifications and documents

| Method | Path | Access | Summary |
| --- | --- | --- | --- |
| GET | `/notifications` | AUTH | List own notifications with unread count |
| POST | `/notifications/{notification_id}/read` | AUTH | Mark one as read |
| POST | `/notifications/read-all` | AUTH | Mark all as read |
| GET | `/documents/{document_id}/link` | AUTH (authorised party) | Issue signed download link |
| GET | `/files/{document_id}/download?token=...` | signed token | Stream document bytes (no session required) |

### AI (`/api/v1/ai`)

| Method | Path | Access | Summary |
| --- | --- | --- | --- |
| GET | `/ai/status` | AUTH | Provider configured? model, deterministic fallback availability |
| POST | `/ai/requirements/extract` | buyer member | Extract structured requirement draft from free text or uploaded brief (validated JSON; budgets/deadlines parsed deterministically) |
| POST | `/ai/negotiation/draft` | buyer/vendor party | Draft negotiation message for a quotation thread; returns editable text |

AI endpoints are rate limited per user. Response includes `provider`, `ai_status`
(`success`/`fallback`), `fallback` flag and `fallback_notice` when applicable.

### Dashboards and analytics

| Method | Path | Access | Summary |
| --- | --- | --- | --- |
| GET | `/dashboard/buyer` | buyer member | Buyer home: summary counts, active requirements, recent activity |
| GET | `/dashboard/vendor` | vendor | Vendor home: profile completion, new opportunities, active quotes/orders |
| GET | `/analytics/buyer` | buyer member | Real procurement analytics from requests/quotes/orders |
| GET | `/analytics/vendor` | vendor | Real pipeline analytics from opportunities/quotes/orders |

### Admin (`/api/v1/admin`, admin scopes)

| Method | Path | Scope | Summary |
| --- | --- | --- | --- |
| GET | `/admin/overview` | any admin | Platform counts and queues |
| GET | `/admin/verifications` | owner, verification | List verification submissions |
| GET | `/admin/verifications/{verification_id}/document` | owner, verification | Signed link + metadata for verification document |
| POST | `/admin/verifications/{verification_id}/review` | owner, verification | Approve/reject with reason; updates vendor status |
| GET | `/admin/users` | owner, support | List users with filters |
| PATCH | `/admin/users/{user_id}/status` | owner, support | Activate/suspend user |
| GET | `/admin/audit` | owner | Search audit log (action, entity type, dates, pagination) |
| GET | `/admin/audit/integrity` | owner | Recompute hash chain: `{valid, checked, first_invalid_seq, head_hash}` |
| GET | `/admin/finance` | owner, finance | Invoices, payments and reconciliation summary |
| GET | `/admin/disputes` | owner, disputes | List disputes |
| POST | `/admin/disputes/{dispute_id}/resolve` | owner, disputes | Resolve or reject with resolution text |
| GET | `/admin/matching-weights` | owner | Default weights, factors, category overrides |
| PUT | `/admin/matching-weights` | owner | Update default or category override (six keys, each 0–100, sum 100 ± 0.01) |

Matching weight body:

```json
{
  "category_id": null,
  "weights": {
    "category": 25, "specification": 20, "location": 15,
    "price": 15, "delivery": 10, "reliability": 15
  }
}
```

## 3. Example flows

### Buyer registers, onboards, posts and awards

```bash
BASE=http://127.0.0.1:8000/api/v1
ORIGIN=http://localhost:3000

# Register
curl -s -X POST "$BASE/auth/register" -H "Content-Type: application/json" -H "Origin: $ORIGIN" \
  -d '{"email":"buyer@example.com","password":"StrongPass#2026","full_name":"Buyer One","phone":"9876543210","account_type":"buyer"}'

# Save cookies from login (browser does this automatically)
curl -s -c cookies.txt -X POST "$BASE/auth/login" -H "Content-Type: application/json" -H "Origin: $ORIGIN" \
  -d '{"email":"buyer@example.com","password":"StrongPass#2026"}'

# Create organisation
curl -s -b cookies.txt -X POST "$BASE/organisations" -H "Content-Type: application/json" -H "Origin: $ORIGIN" -d '{...}'

# Create and publish a request
curl -s -b cookies.txt -X POST "$BASE/requests" -H "Content-Type: application/json" -H "Origin: $ORIGIN" \
  -H "Idempotency-Key: req-001" -d '{...}'
curl -s -b cookies.txt -X POST "$BASE/requests/$REQUEST_ID/publish" -H "Origin: $ORIGIN"
```

### Vendor quotes, buyer compares, awards, fulfils

1. `GET /opportunities` → `POST /opportunities/{request_id}/quotes`.
2. Buyer: `GET /requests/{request_id}/comparison`, `POST /quotations/{id}/counter-offers`, accept,
   then `POST /requests/{request_id}/award` with `{ "quotation_id": "...", "notes": "..." }`.
3. Buyer signs contract: `POST /contracts/{contract_id}/sign`; vendor signs the same endpoint.
4. Vendor acknowledges: `POST /orders/{po_id}/acknowledge`.
5. Vendor updates milestones: `POST /milestones/{milestone_id}/update`.
6. Buyer confirms milestone: `POST /milestones/{milestone_id}/confirm`; when all are confirmed the PO
   and contract become `completed`.
7. Vendor invoices: `POST /orders/{po_id}/invoices`; buyer records payment:
   `POST /invoices/{invoice_id}/payments`; vendor confirms: `POST /payments/{payment_id}/confirm`.
8. Buyer reviews: `POST /orders/{po_id}/review`.

The backend E2E test (`backend/tests/test_workflow_e2e.py`) exercises this entire lifecycle and is the
authoritative example of valid payloads.

## 4. Rate limits (defaults)

| Action | Key | Limit |
| --- | --- | --- |
| Login | client IP | 30 / 5 min |
| Login | email | 10 / 5 min |
| Register | client IP | 10 / hour |
| Change password | user | 10 / hour |
| OTP request | client IP / email | 20 / 5 min · 5 / 5 min (plus 30 s resend cooldown) |
| OTP verify | client IP / email | 30 / 5 min · 10 / 5 min (plus 5 attempts per code) |
| Google sign-in | client IP | 30 / 5 min |
| AI requirement extract | user | 20 / 5 min |
| AI negotiation draft | user | 30 / 5 min |

Limits return `429 RATE_LIMITED` with `Retry-After` set to the remaining window and
`details.retry_after_seconds` (when `REDIS_URL` is configured, limits are shared atomically across API
replicas; otherwise the in-process fallback is used). JSON request bodies larger than
`MAX_JSON_BODY_BYTES` (default 1 MB) are rejected before parsing with `413 PAYLOAD_TOO_LARGE`. OTP-specific
codes include `ACCOUNT_NOT_FOUND` (404, login for an unknown email), `EMAIL_TAKEN` (409, signup for an
existing email), `OTP_RESEND_COOLDOWN` (429), `OTP_INVALID` (401), `OTP_EXPIRED` (401),
`OTP_ATTEMPTS_EXCEEDED` (429), `OTP_NOT_FOUND` (401), `EMAIL_NOT_CONFIGURED` (503), and Google codes
`GOOGLE_NOT_CONFIGURED` (503) / `GOOGLE_TOKEN_INVALID` (401).

**OTP request example**

```json
// POST /api/v1/auth/otp/request
{ "email": "buyer@demo.onvora.app", "purpose": "login" }

// 200 (demo deployment with OTP_DEMO_MODE=true for @demo.onvora.app only)
{
  "sent": true,
  "channel": "email",
  "delivery": "demo",
  "expires_in": 600,
  "resend_in": 30,
  "demo_code": "482913"
}
```
