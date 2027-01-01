# ONVORA Architecture

> **Connect. Procure. Grow.** — an AI-assisted B2B procurement marketplace for Indian businesses.

ONVORA is a two-application monorepo:

| Application | Path | Stack | Responsibility |
| --- | --- | --- | --- |
| Web client | `frontend/` | Next.js 16 (App Router), React 19, TypeScript 5.9, Tailwind CSS 4, TanStack Query 5 | Mobile-first, app-like UI for buyers, vendors and admins; same-origin API proxy |
| API | `backend/` | FastAPI, SQLAlchemy 2.0 (sync), psycopg 3, Alembic, PostgreSQL | Auth, RBAC, tenant isolation, workflow state machines, server-side money math, AI orchestration, audit trail |

```
┌──────────────────────────── Browser (mobile-first PWA-style UI) ───────────────────────────┐
│  Buyer app          Vendor app          Admin console          Public site                   │
│  /dashboard         /vendor/dashboard   /admin/*               /, /vendors, /login           │
└───────────────────────────────────────┬───────────────────────────────────────────────────┘
                                        │ HTTPS, HttpOnly cookies (first-party)
                                        ▼
┌───────────────────────────── Next.js web server (Netlify / Node / Docker) ──────────────────┐
│  App Router pages + client components (TanStack Query)                                      │
│  Rewrites:  /api/:path*  ─┐                                                                  │
│             /health*    ──┼──►  BACKEND_URL (FastAPI)                                        │
│  Security headers, typed API client (src/lib/api.ts), single-flight refresh on 401          │
└───────────────────────────────────────┬───────────────────────────────────────────────────┘
                                        │
                                        ▼
┌───────────────────────────── FastAPI — /api/v1 (Render / Docker) ───────────────────────────┐
│  Middleware: request id, security headers, no-store API cache, CORS (credentials)            │
│  Auth dependency: JWT (cookie or Bearer) → DB user → token_version check → DB role lookup    │
│  CSRF origin guard on cookie-authenticated mutations                                        │
│  Routers: auth · organisations · vendors · requests · opportunities · quotations · orders   │
│           notifications · files · ai · admin · meta · dashboard                              │
│  Services: access (permissions) · requests · quotations · awards · matching · ai · files    │
│            accounts · admin · notifications · audit · idempotency · dashboards · taxonomy   │
│  Errors: {"error": {code, message, details}, "request_id": "..."}                            │
└──────────────┬───────────────────────────┬────────────────────────────┬──────────────────────┘
               │                           │                            │
               ▼                           ▼                            ▼
     PostgreSQL 16+ (45 tables)     Private document blobs        Optional AI provider
     Money NUMERIC(14,2), JSONB,    (in DB, signed URL,           OpenAI-compatible chat
     UUID PKs, CHECK constraints,   HMAC + expiry + nonce)        completions; deterministic
     tamper-evident audit chain                                    rules engine fallback
```

## 1. Core design principles

1. **The server owns truth.** Roles, permissions, tenant scope, workflow transitions, deadlines, totals,
   tax and balances are computed or verified on the server. Request bodies never carry an organisation,
   vendor, author or actor identity.
2. **No fabricated data.** Ratings appear only after a completed order is reviewed; verification badges
   only after an admin approves documents; analytics use real records; seeded data is prefixed
   `[DEMO DATA]`.
3. **AI assists, humans decide.** AI extracts structured requirement fields and drafts negotiation
   messages. Output is schema-validated and grounded in the user's input; a deterministic rules engine
   runs when no LLM is configured or when the LLM fails. AI cannot price, award, sign, invoice or pay.
4. **Append-only commercial records.** Quotations have immutable version snapshots, contracts have
   version snapshots, and sensitive actions append to a hash-chained audit log.
5. **Single deployable unit per tier.** One Next.js app, one FastAPI app, one PostgreSQL database.

## 2. Backend layering

```
app/
├── main.py                 App factory, middleware, exception handlers, health, router mounting
├── core/
│   ├── config.py           pydantic-settings; normalises postgres:// URLs to psycopg3
│   ├── db.py               Engine, SessionLocal, get_db dependency
│   ├── security.py         Argon2 hashing, HS256 JWT, refresh tokens, Fernet encryption,
│   │                       HMAC signed file tokens
│   ├── money.py            Decimal totals, ROUND_HALF_UP, tax, client-total verification
│   ├── validators.py       GSTIN, PAN, IFSC, HSN, pincode, phone, password policy
│   ├── errors.py           AppError hierarchy → error envelope
│   ├── rate_limit.py       In-process sliding-window limiter (single instance)
│   ├── clock.py            UTC time helpers (deadline tests can travel in time)
│   └── refs.py             Prefixed, unambiguous public references (e.g. RFQ-…, PO-…)
├── api/
│   ├── deps.py             Auth resolution, CSRF origin guard, rate limit helper
│   └── routes/             Thin HTTP layer: validate input, call service, serialise output
├── schemas/                Pydantic request/response models
├── services/               Business logic and invariants (all transactional)
├── models/                 SQLAlchemy 2.0 ORM models, grouped by domain
├── data/categories.py      16 seeded procurement categories with specification templates
└── seed.py                 Idempotent, clearly-labelled demo seed (python -m app.seed)
```

Routes do not implement business rules. Each service receives `Session`, the resolved `AuthContext`, and
validated input, performs permission checks and state transitions, writes audit logs in the same
transaction, and commits once.

### Request pipeline

1. `request_context` middleware assigns/propagates `X-Request-ID` and adds security headers.
2. `CORSMiddleware` allows only configured origins with credentials.
3. `get_auth` extracts the access token (Bearer or `onvora_access` cookie), verifies JWT signature,
   expiry, issuer and `typ`, loads the user, rejects inactive users, checks `token_version`, and records
   whether authentication came from a cookie.
4. For cookie-authenticated non-GET requests, `verify_csrf_origin` requires `Origin` (or `Referer`)
   to match `CORS_ORIGINS` / `FRONTEND_URL`.
   Passwordless flows (`app/services/identity.py`) issue the same cookies and session payload:
   email OTP stores only a keyed hash of a 6-digit single-use code in `auth_otp_challenges` (10 min,
   5 attempts, resend cooldown), and Google sign-in validates a Google Identity Services ID token
   (audience, issuer, verified email, expiry) before linking the Google `sub` in `oauth_accounts`.
5. Dependencies enforce permission bundles and resolve organisation/vendor scope from DB memberships.
6. Domain services raise typed `AppError`s (`NotFoundError`, `ForbiddenError`, `ConflictError`, …).
7. Exception handlers render the uniform error envelope with `request_id`; validation errors include
   `details.fields[]` used by forms to highlight inputs.

### Permission model

- `users.account_type` is `buyer`, `vendor` or `admin`.
- **Buyer** permissions come from `organisation_members.role` (`org_admin`, `org_member`), resolved fresh
  on every request. There is no multi-org switcher in the MVP: one active organisation membership per
  buyer account.
- **Vendor** users have a single `vendor_members` row (role `vendor_admin` in the MVP). Every vendor
  query is scoped by the resolved `vendor_id`.
- **Admin** users have `admin_scope` in `owner`, `verification`, `support`, `disputes`, `finance`.
  Scopes gate admin sections (for example verification reviewers need `verification` or `owner`;
  finance needs `finance` or `owner`; audit needs `owner`).
- Permission bundles live in `app/services/access.py` (`ORG_PERMISSIONS`, `VENDOR_PERMISSIONS`,
  `ADMIN_SCOPE_PERMISSIONS`). Route handlers call `require_permission(...)`/`require_org`/`require_vendor`.

### Tenant isolation

- Buyer resources carry `organisation_id`; every fetch filters by the authenticated user's organisation.
- Vendor resources carry `vendor_id`; vendors only see open/public opportunities matching their categories,
  requests they were invited to, their own quotations, their own POs/invoices/disputes.
- Cross-tenant access returns `404` (resource not found) rather than leaking existence.
- A vendor never sees competitors' quotations, counts of bids, or other vendors' prices.
- Documents are authorised by domain relationships (`can_access_document`) before a signed link is
  issued; the download endpoint itself accepts only a short-lived signed token.

## 3. Domain workflow

```mermaid
stateDiagram-v2
    [*] --> DRAFT: buyer creates request
    DRAFT --> OPEN: publish (validates completeness, computes matches)
    DRAFT --> CANCELLED: cancel
    OPEN --> UNDER_REVIEW: buyer closes bidding
    OPEN --> EXPIRED: deadline passes (lazy on read)
    UNDER_REVIEW --> EXPIRED: deadline passes (lazy on read)
    OPEN --> AWARDED: award quotation
    UNDER_REVIEW --> AWARDED: award quotation
    EXPIRED --> AWARDED: award quotation
    OPEN --> CANCELLED: cancel
    UNDER_REVIEW --> CANCELLED: cancel
    EXPIRED --> CANCELLED: cancel
```

Quotations live only while the request is `OPEN` and before `valid_until`/deadline:

```mermaid
stateDiagram-v2
    [*] --> submitted: vendor submits while OPEN & before deadline
    submitted --> revised: vendor revises (new immutable version)
    clarification_requested --> revised: vendor answers via revision
    revised --> revised: further revisions
    submitted --> withdrawn: vendor withdraws
    clarification_requested --> withdrawn
    revised --> withdrawn
    submitted --> awarded: request awarded
    revised --> awarded
```

Award and fulfilment (`app/services/awards.py`):

```mermaid
flowchart LR
    A[Buyer awards quotation] --> B[PO issued + Contract pending_signature + default milestone]
    B --> C[Buyer signs contract → signed_buyer]
    C --> D[Vendor signs → active]
    B --> E[Vendor acknowledges PO → acknowledged]
    D --> F[Vendor updates milestone pending → in_progress → completed]
    E --> F
    F --> G[Buyer confirms completed milestone]
    G --> H{All milestones confirmed?}
    H -- yes --> I[PO + contract → completed]
    I --> J[Vendor raises invoice]
    J --> K[Buyer records payment ≤ balance due]
    K --> L[Vendor confirms payment; invoice paid when confirmed ≥ total]
    I --> M[Buyer reviews once]
    I --> N[Either party raises dispute; one active per PO]
    N --> O[Admin resolves or rejects; raiser may withdraw]
```

Invariants enforced in services:

- One quotation per `(request, vendor)`. Revision increments `version_number` and inserts an immutable
  `quotation_versions` snapshot; `quotations` holds the current projection.
- Totals are computed from line items using `Decimal` (`ROUND_HALF_UP`). If a client sends optional
  totals that differ from server math, the API rejects with `QUOTE_TOTAL_MISMATCH`.
- The request deadline is authoritative. Quotes after close/deadline are rejected; expiry is applied
  lazily when requests are read (`app/services/requests.py`).
- Negotiation is an append-only thread (`negotiations`, `negotiation_messages`) with counter-offers
  (`counter_offers`). Accepting a counter-offer creates a new quotation version marked
  `negotiated_adjustment`; it never mutates history.
- One invoice per PO in the MVP; payments may be partial and never exceed outstanding balance.
  An invoice is `partially_paid` while any recorded/confirmed payments exist, and `paid` once confirmed
  payments cover the total.
- One review per completed PO by the buyer organisation; one active dispute per PO at a time.
- `Idempotency-Key` is supported on request creation and quotation submission: replays return the
  original response without duplicating records.

## 4. Matching engine (`app/services/matching.py`)

Versioned as `matching-v1.0`. Matches are scored when a request is published and refreshed when needed.
Weights come from `matching_weight_configs` (platform default or per-category override) and must sum to
100 across six factors:

| Factor | Default weight | Signals |
| --- | --- | --- |
| Category match | 25 | Vendor offers the request category |
| Specification match | 20 | Catalogue items and tags overlap requested specs |
| Location / serviceability | 15 | Vendor service locations cover the request state/city |
| Price competitiveness | 15 | Vendor indicative catalogue pricing vs request budget where disclosed |
| Delivery fit | 10 | Delivery lead time against required-by date |
| Vendor reliability | 15 | Real completed orders, reviews, verification and responsiveness |

Admins can view and edit default weights and category overrides (`GET/PUT /admin/matching-weights`).
The engine explains each score with factor contributions; it never invents ratings or prices.

## 5. AI architecture (`app/services/ai.py`, `ai_rules.py`)

Three assistive capabilities, each logged in `ai_agent_sessions` with provider, status, tokens, latency
and structured output:

1. **Requirement extraction** (`POST /ai/requirements/extract`) — turns a free-text brief into structured
   title, category, quantity/unit, budget (only if stated), delivery location/date, preferences and
   suggested specifications with missing/ambiguous flags. Budgets and deadlines always come from the
   deterministic parser; the LLM is never trusted to guess them.
2. **Quotation comparison** (`GET /requests/{id}/comparison`) — deterministic analysis of submitted
   quotations: price deltas, spec compliance counts, delivery/risk notes. Never claims a "best" price or
   invents market benchmarks. The UI states that the cheapest quotation is not automatically the best.
3. **Negotiation draft** (`POST /ai/negotiation/draft`) — drafts a message for the requesting party from
   the thread context. The user edits and sends it manually; the draft is flagged `is_ai_drafted`.

Provider modes (`AI_PROVIDER`):

- `rules` — default; pure deterministic extraction and drafting. No external calls, no API key.
- `openai` / `openai_compatible` — OpenAI Chat Completions-compatible endpoint with JSON-object output.
  The response is parsed, validated with Pydantic models (`LLMExtraction`, `LLMAnalysis`, `LLMDraft`),
  and checked against source text (numbers and quotes must be grounded). Any timeout, HTTP error,
  malformed JSON or validation failure silently falls back to the deterministic engine and the session is
  marked `fallback` with a `fallback_notice`.

`GET /ai/status` reports whether an LLM is configured, the provider name and the fallback status.

## 6. Frontend architecture

- **App Router routes** (all client-rendered behind `RequireAuth`, with a public landing and directory):

  | Area | Routes |
  | --- | --- |
  | Public | `/` landing, `/vendors`, `/vendors/[id]`, `/login`, `/register`, `/invite/[token]` |
  | Buyer | `/dashboard`, `/requirements`, `/requirements/new`, `/requirements/[id]`, `/requirements/[id]/edit`, `/find-vendors`, `/analytics` |
  | Vendor | `/vendor/dashboard`, `/vendor/opportunities`, `/vendor/opportunities/[id]`, `/vendor/quotes`, `/vendor/profile`, `/vendor/catalogue`, `/vendor/verification`, `/vendor/analytics` (legacy `/vendor/orders*`, `/vendor/quotes/[id]` redirect to shared routes) |
  | Shared (buyer + vendor) | `/orders`, `/orders/[id]`, `/quotes/[id]`, `/disputes`, `/notifications`, `/settings` |
  | Admin | `/admin`, `/admin/verifications`, `/admin/disputes`, `/admin/payments`, `/admin/users`, `/admin/audit`, `/admin/matching` |
  | Onboarding | `/onboarding/organisation`, `/onboarding/vendor` |

- **`AppShell`** provides the desktop sidebar and mobile bottom navigation with role-specific items.
  `RequireAuth` checks the session via `GET /auth/me` and redirects unauthorised roles to their home.
- **Typed API client** (`src/lib/api.ts`): `api<T>(path, init)` calls `/api/v1${path}` with
  `credentials: "include"`. On a 401 it performs a single-flight `POST /auth/refresh` and retries once.
  Errors become `ApiError { status, code, message, fields, requestId }`; forms map `fields[]` onto inputs.
- **Server state** via TanStack Query with per-resource query keys and invalidation after mutations.
- **Design system** in `globals.css`: Tailwind 4 `@theme` tokens (night navy / near-black surfaces,
  electric blue and aqua accents, mist text, line borders), Sora + Inter fonts, and reusable component
  classes (`.card`, `.btn`, `.input`, `.chip`, `.eyebrow`, …). The mobile layout mirrors the supplied
  product mockup: buyer quick actions (Post Requirement, Find Vendors, Track Orders, AI Assistant,
  Analytics, My Account) and Active Requirements; vendor "New Business Opportunities Await", Vendor
  Profile completion, Active Opportunities and bottom navigation.
- **First-party cookies**: the browser only talks to the web origin. Next.js rewrites `/api/*`, `/health`
  and `/health/*` to `BACKEND_URL`, so cookies are set on the web origin and work across environments
  without third-party cookie restrictions.
- **Money display** uses `format.ts` helpers; forms such as `QuoteForm` never send client-computed totals
  (preview only), so the server always computes the authoritative quote.

## 7. Cross-cutting concerns

- **Audit trail** (`app/services/audit.py`): `audit_logs` rows store `seq`, `prev_hash`, `event_hash`
  and canonical JSON metadata. `audit_chain_state` is a single row locked with `SELECT … FOR UPDATE`
  to serialise appenders. `GET /admin/audit/integrity` recomputes the chain and reports `valid`,
  `checked`, `first_invalid_seq` and `head_hash`.
- **Notifications** (`app/services/notifications.py`): in-app notifications with deep links
  (`/vendor/orders`, `/vendor/quotes/{id}` etc., handled by redirect pages) and optional email
  delivery through Resend (`EMAIL_BACKEND=resend`) or SMTP (`EMAIL_BACKEND=smtp`); `noop` is the default
  and is also used for email OTP challenges in local development (code returned as `demo_code`).
- **Rate limiting**: sliding window per IP/subject on login (IP + email), registration, password
  change, OTP, Google and AI extraction/drafting. Uses an atomic Redis Lua script when `REDIS_URL` is
  set (shared across replicas, with hashed keys) and falls back to the bounded in-process store when
  Redis is unavailable. JSON bodies are capped at `MAX_JSON_BODY_BYTES`.
- **Bidding intelligence** (`app/services/bidding.py`): `GET /requests/{id}/bid-insights` derives
  target reference, negotiation room and signals solely from quotations on that request and the
  buyer's own budget — deterministic, tenant-scoped and never LLM-generated.
- **Uploads** (`app/services/files.py`): PDF/JPG/JPEG/PNG/DOCX/XLSX up to `MAX_UPLOAD_BYTES` (10 MB),
  extension/Content-Type/MIME magic validation, ZIP-structure check for OOXML, filename sanitisation,
  EICAR malware-signature screening, SHA-256 storage, private bytes in `document_blobs`. Admins and
  authorised parties receive short-lived HMAC-signed URLs (`GET /files/{id}/download?token=`).
- **Idempotency** (`app/services/idempotency.py`): `idempotency_keys` stores a scoped key, request hash
  and response snapshot; identical replay returns the stored response, a different body with the same key
  returns a conflict.
- **Config**: `pydantic-settings` reads backend `.env` (and repo-root `.env`), validates on startup,
  and normalises `postgres://`/`postgresql://` URLs for psycopg3.
- **Observability**: structured request logs with method, path, status, duration and `request_id`;
  `GET /health` liveness and `GET /health/ready` database readiness; `X-Request-ID` response header.

## 8. Deployment topology

| Tier | Recommended free hosting | Notes |
| --- | --- | --- |
| Web | Render Node web service (`onvora-web`); Netlify or Vercel alternatives | `frontend/`, env `BACKEND_URL` = API public URL |
| API | Render Docker web service (`render.yaml`) | Root `backend/`, container runs `alembic upgrade head` then uvicorn |
| Database | Render Postgres (free) or Neon | `DATABASE_URL` with TLS; Render internal/external URLs both work |

See [docs/DEPLOYMENT.md](DEPLOYMENT.md) for step-by-step instructions and environment variable tables.
Docker Compose provides a single-command local stack (`docker compose up --build`).
