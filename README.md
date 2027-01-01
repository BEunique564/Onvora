# ONVORA

### Connect. Procure. Grow.

**An original, trust-first B2B procurement marketplace for Indian businesses** — post requirements,
discover suppliers, compare versioned quotations, negotiate, award, and manage purchase orders,
contracts, milestones, invoices, payments, reviews and disputes in one mobile-first, app-like workspace.

[![CI](https://github.com/BEunique564/Onvora/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/BEunique564/Onvora/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-F97316.svg)](LICENSE)
[![Next.js](https://img.shields.io/badge/Next.js-16.5-000000?logo=nextdotjs)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.133+-009688?logo=fastapi)](https://fastapi.tiangolo.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%2B-4169E1?logo=postgresql)](https://www.postgresql.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript)](https://www.typescriptlang.org/)

> ### Live demo — deployed on Render
> - **Web app:** <https://onvora-web.onrender.com>
> - **API & Swagger UI:** <https://onvora-api.onrender.com/api/docs> · readiness <https://onvora-api.onrender.com/health/ready>
> - **Demo accounts:** password `OnvoraDemo#2026` · `buyer@demo.onvora.app` · `vendor@demo.onvora.app` · `admin@demo.onvora.app` (plus `buyer2`, `vendor2`, `vendor3` variants)
> - **Email OTP on the demo:** open `/login` → **Email OTP** → use a `@demo.onvora.app` account; the one-time code is shown on screen (demo mode, restricted to demo accounts). Real inbox delivery is enabled by configuring `EMAIL_BACKEND=resend|smtp`.
> - **Google sign-in:** implemented and tested end-to-end; enabled simply by adding `GOOGLE_CLIENT_ID` to the API environment (no frontend rebuild). Without it, the login page shows a clear notice and offers OTP/password.
>
> Render free services cold-start (~30–60 s after inactivity). Seeded records are labelled `[DEMO DATA]`.

![ONVORA design reference](docs/assets/ui-mockup.jpeg)

---

## Highlights

- **Original "Bharat Market" theme** — warm white surfaces, deep navy ink, marigold primary actions and
  teal trust accents; an IndiaMART-inspired, trust-first marketplace experience with **no third-party
  logos, trade dress, copyrighted images or copied text**. Landing page includes supplier search,
  category tiles, verified supplier cards, live database stats and buyer/seller journeys.
- **Full procurement lifecycle** — draft → publish → invite/discover → quote (immutable versions) →
  compare → negotiate / counter-offer → award → purchase order + contract → milestones → invoice →
  payment → review → dispute resolution.
- **Three secure ways to sign in** — password (Argon2id), single-use **email OTP** (hashed codes, 10-min
  expiry, attempt limits, resend cooldown) and **Google Identity Services** (server-side ID-token
  verification, audience/issuer checks, account linking by Google subject). Plus rotating refresh tokens
  with reuse detection, HttpOnly first-party cookies and CSRF origin guard.
- **Server-authoritative security** — database-resolved RBAC, strict tenant isolation, tamper-evident
  audit chain, private documents via short-lived signed URLs, upload validation and rate limits.
- **Server-side money math** — `NUMERIC(14, 2)` + `Decimal` (`ROUND_HALF_UP`); client totals are
  optional and verified (`QUOTE_TOTAL_MISMATCH`); immutable quotation and contract versions.
- **AI with deterministic fallback** — requirement extraction, quotation comparison and negotiation
  drafting work with zero API keys (`AI_PROVIDER=rules`). Optional OpenAI-compatible output is
  schema-validated, grounded and automatically falls back. AI never invents prices, ratings or commitments.
- **Scale-ready & AI-agent hardened** — optional Redis-backed atomic rate limits shared across API
  replicas (automatic in-memory fallback), stateless JWT auth, hot-path PostgreSQL indexes, JSON body
  limits, strict CSP/COOP/CORP/HSTS browser hardening, body-size guards and a tamper-evident audit chain.
- **Bidding & negotiation intelligence** — buyer-only `bid-insights` computes lowest/average/spread,
  negotiation room, budget/deadline signals and a recommended next action exclusively from bids received
  on that request (never invented market prices, never LLM-generated), alongside 1-to-1 negotiation and
  counter-offers.
- **Mobile & laptop ready** — installable PWA manifest with app shortcuts, mobile bottom navigation,
  responsive grids, SEO `robots`/`sitemap`, skeleton loading states and strict CSP.
- **Production-ready delivery** — 45-table PostgreSQL schema with reversible Alembic migrations
  (`0001_initial` → `0002_passwordless_identity`), 43 backend tests, CI/CD, Docker Compose and a
  Render Blueprint that provisions both API and web from GitHub.

## Demo accounts

| Role | Email | Password | Entry point |
| --- | --- | --- | --- |
| Buyer (org admin) | `buyer@demo.onvora.app` | `OnvoraDemo#2026` | `/dashboard` |
| Buyer (second org, isolation demos) | `buyer2@demo.onvora.app` | `OnvoraDemo#2026` | `/dashboard` |
| Vendor (verified-style demo profile) | `vendor@demo.onvora.app` | `OnvoraDemo#2026` | `/vendor/dashboard` |
| Vendor (pending verification) | `vendor2@demo.onvora.app` | `OnvoraDemo#2026` | `/vendor/dashboard` |
| Vendor (secondary) | `vendor3@demo.onvora.app` | `OnvoraDemo#2026` | `/vendor/dashboard` |
| Admin (owner scope) | `admin@demo.onvora.app` | `OnvoraDemo#2026` | `/admin` |

Seeded records (organisations, vendors, requests, quotations, POs, invoices, review, verification
submissions) are prefixed `[DEMO DATA]` and generated by `backend/app/seed.py` (`python -m app.seed`).
No ratings, verification badges or metrics are fabricated; ratings exist only after a completed order
is reviewed and landing figures are read live from the database.

## Feature tour

### Public marketplace

- Marketplace landing with live search, category select, popular searches, live stats, trust strip,
  16 category tiles, verified supplier cards, 6-step workflow, buyer/seller value propositions and CTA.
- Public supplier directory with search, category and state filters, verified-only toggle, sorting and
  pagination (`/vendors`); supplier profiles hide contact details from anonymous visitors.
- Password / Email OTP / Google login and registration; invitation acceptance page.

### Buyer organisation

- Onboarding with GSTIN/PAN validation, addresses, sourcing categories; team invitations and roles
  (`org_admin`, `org_member`).
- **Home dashboard** — "Smarter Procurement for a Stronger Business": quick actions and Active Requirements.
- **Requirement composer** — product/service, RFQ/RFP, specs, budget visibility, delivery location/date,
  deadline, visibility (`public` / `invited_only`), attachments, AI extraction from a plain-language brief.
- **Vendor discovery** — explainable match scores, public directory, saved vendors, direct invitations.
- **Quote comparison & negotiation** — side-by-side comparison, price/spec/delivery analysis,
  clarification threads, counter-offers, immutable quotation version history.
- **Orders** — sign contracts, confirm milestones, record payments, review completed orders, raise and
  withdraw disputes. Analytics are computed from real records.

### Vendor

- **Home** — "New Business Opportunities Await", profile completion, active opportunities.
- Onboarding, profile, service locations, categories, catalogue items, verification submissions with
  private document upload.
- Opportunity feed (public matching categories + direct invitations) with accept/decline.
- Quotation submission while the request is open and before the deadline; revisions create new immutable
  versions. Negotiation inbox, counter-offer responses and editable AI negotiation drafts.
- Orders: acknowledge PO, sign contract, progress milestones, raise invoice, confirm payments, raise disputes.

### Admin console

- Overview queues; verification review with signed document access; dispute resolution; finance
  reconciliation view; user directory with activate/suspend; audit explorer with hash-chain integrity
  verification; matching-weight editor (six factors totaling 100, default + category overrides).

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser (mobile-first UI)"]
        B[Buyer app]
        V[Vendor app]
        A[Admin console]
        P[Public marketplace]
    end
    Browser -->|"HTTPS · HttpOnly first-party cookies"| W["Render onvora-web<br/>Next.js 16 · rewrites /api/* · /health*"]
    W -->|"BACKEND_URL"| API["Render onvora-api<br/>FastAPI /api/v1 · RBAC · CSRF · state machines · money math"]
    API --> DB[(Render Postgres<br/>45 tables · Alembic)]
    API --> BLOB[(Private document blobs)]
    API -.->|optional| LLM[OpenAI-compatible LLM]
    API --> RULES[Deterministic rules engine<br/>always available]
    API --> MAIL[Resend / SMTP<br/>OTP + notifications]
    API --> GOOGLE[Google tokeninfo<br/>ID token verification]
```

- The Next.js server proxies `/api/*` to the FastAPI backend so cookies stay first-party on every host.
- All permissions, tenant scoping, totals, tax, deadlines and workflow transitions are enforced in
  backend services — never in the UI.
- Documents are stored privately and served through short-lived HMAC-signed links.
- Sensitive actions append to a SHA-256 hash-chained audit log with an admin integrity check.

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for request lifecycle, state machines, matching engine,
AI architecture and design decisions ([docs/DECISIONS.md](docs/DECISIONS.md)).

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js 16.5 (App Router, standalone output), React 19.3, TypeScript 5.9, Tailwind CSS 4.3, TanStack Query 5, react-hook-form 7, Zod 4, lucide-react |
| Backend | Python 3.11+, FastAPI 0.133+, SQLAlchemy 2.0 (sync), psycopg 3, Alembic, Pydantic 2, PyJWT, Argon2, cryptography (Fernet), httpx |
| Database | PostgreSQL 16+ (tested on 18); UUID keys, `NUMERIC(14,2)`, JSONB, CHECK-constrained enums, 45 tables |
| Auth | Password (Argon2id) · Email OTP (hashed, single-use) · Google Identity Services ID token · JWT access + rotating refresh tokens |
| AI | Deterministic rules engine (default) + optional OpenAI-compatible Chat Completions with strict JSON schema validation and automatic fallback |
| Quality | pytest (43 tests), ruff, ESLint 9, TypeScript strict, GitHub Actions CI, Dependabot |
| Delivery | Docker multi-stage images, Docker Compose, Render Blueprint (API + web + Postgres), Netlify/Vercel alternatives |

## Repository structure

```text
onvora/
├── .github/
│   ├── workflows/ci.yml          # backend lint/tests, migration reversibility, frontend build, docker builds
│   └── dependabot.yml
├── backend/
│   ├── app/
│   │   ├── api/routes/           # auth, organisations, vendors, requests, opportunities, quotations,
│   │   │                         # orders, notifications, files, ai, admin, meta, dashboard
│   │   ├── core/                 # config, db, security, money, validators, errors, rate_limit, clock, refs
│   │   ├── models/               # 45-table SQLAlchemy schema
│   │   ├── schemas/              # Pydantic request/response models
│   │   ├── services/             # business logic, identity (OTP/Google), matching, AI, audit, files
│   │   ├── main.py               # app factory, middleware, health, error handlers
│   │   └── seed.py               # idempotent demo seed
│   ├── migrations/versions/      # 0001_initial, 0002_passwordless_identity
│   ├── tests/                    # unit, auth/security, passwordless auth, tenant isolation, deadlines/AI, E2E
│   └── Dockerfile · requirements*.txt · pyproject.toml · alembic.ini · .env.example
├── frontend/
│   ├── src/app/                  # App Router pages: marketplace, auth, buyer, vendor, shared, admin
│   ├── src/components/           # AppShell, SiteHeader, UI kit, GoogleAuthButton, directory, QuoteForm
│   ├── src/lib/                  # API client, types, hooks, formatting, status metadata, icons
│   ├── src/app/globals.css       # "Bharat Market" design tokens and component theme
│   └── next.config.ts · Dockerfile · package.json · .env.example
├── docs/                         # PRD, ARCHITECTURE, DATABASE, API, SECURITY, DECISIONS,
│                                 # IMPLEMENTATION_PLAN, DEPLOYMENT, design mockup
├── docker-compose.yml            # postgres + backend + frontend
├── render.yaml                   # Render Blueprint: onvora-api (Docker) + onvora-web (Node)
├── netlify.toml                  # Netlify alternative for the web app
├── Makefile · CONTRIBUTING.md · LICENSE · .editorconfig · .gitignore · .gitattributes
```

## Quick start

**Prerequisites:** Python 3.11+, Node.js 20.9+ (22 recommended), PostgreSQL 16+ running locally.

### 1. Database

```sql
CREATE USER onvora WITH PASSWORD 'onvora';
CREATE DATABASE onvora OWNER onvora;
CREATE DATABASE onvora_test OWNER onvora;
```

The default `backend/.env.example` expects `postgresql+psycopg://onvora@127.0.0.1:55432/onvora`
(trust auth on port 55432). Adjust `DATABASE_URL` in `backend/.env` or run PostgreSQL on 55432. Any
managed Postgres URL (`postgres://` or `postgresql://`) is normalised automatically.

### 2. Backend

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
Copy-Item .env.example .env      # edit DATABASE_URL if needed
alembic upgrade head
python -m app.seed               # optional demo data
uvicorn app.main:app --reload --port 8000
```

```bash
# macOS / Linux
cd backend && python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env
alembic upgrade head && python -m app.seed
uvicorn app.main:app --reload --port 8000
```

- API root: <http://127.0.0.1:8000> · Swagger UI: <http://127.0.0.1:8000/api/docs> · readiness:
  <http://127.0.0.1:8000/health/ready>

### 3. Frontend

```powershell
cd frontend
npm ci
Copy-Item .env.example .env.local
npm run dev
```

Open <http://localhost:3000>. In development the login page provides one-click demo buttons and email
OTP codes appear on screen (no inbox required). To test Google locally, set `GOOGLE_CLIENT_ID` in
`backend/.env` and add `http://localhost:3000` as an Authorized JavaScript origin.

## Authentication setup

### Email OTP

- `POST /api/v1/auth/otp/request` → `{ email, purpose: "login" | "signup", account_type?, full_name?, phone? }`
- `POST /api/v1/auth/otp/verify` → `{ email, code }` → session cookies.
- Codes are 6 digits, hashed with `SECRET_KEY`, single-use, expire in 10 minutes, allow 5 attempts and
  have a 30-second resend cooldown. Old codes are invalidated when a new one is requested.
- **Delivery:** set `EMAIL_BACKEND=resend` with `RESEND_API_KEY` and a verified `EMAIL_FROM`, or
  `EMAIL_BACKEND=smtp` with `SMTP_HOST/PORT/USERNAME/PASSWORD`. In local development with
  `EMAIL_BACKEND=noop` the response includes `demo_code`. On a public demo deployment,
  `OTP_DEMO_MODE=true` returns `demo_code` **only for `@demo.onvora.app` accounts**; other emails get a
  clear `503 EMAIL_NOT_CONFIGURED` until a provider is configured.

### Google sign-in

1. Google Cloud Console → APIs & Services → Credentials → Create credentials → OAuth client ID → Web
   application.
2. Authorized JavaScript origins: your web origin (for the live demo: `https://onvora-web.onrender.com`;
   for local: `http://localhost:3000`).
3. Set `GOOGLE_CLIENT_ID=<client-id>` on the API — Render Dashboard → `onvora-api` → Environment, or
   `backend/.env` locally. No frontend rebuild is needed: `/api/v1/meta/config` publishes
   `google_enabled` and the client ID at runtime.
4. The login and register pages render the official Google button. New Google users choose Buyer or
   Vendor; existing emails with a verified Google account are linked by verified email, and returning
   users are matched by their Google subject (`oauth_accounts`).

## Docker Compose

```bash
docker compose up --build -d
docker compose exec backend python -m app.seed   # optional demo data
```

- Web <http://localhost:3000> · API <http://localhost:8000> · PostgreSQL persisted in `onvora_pgdata`.
- The backend image runs `alembic upgrade head` before starting uvicorn and runs as a non-root user.
- The frontend image builds Next.js in standalone mode (`BACKEND_URL=http://backend:8000`).

## Configuration

Copy the examples: `backend/.env.example` → `backend/.env`, `frontend/.env.example` →
`frontend/.env.local`. Full tables live in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#5-environment-variables-reference).

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql+psycopg://onvora@127.0.0.1:55432/onvora` | PostgreSQL connection (managed URLs auto-normalised) |
| `SECRET_KEY` | dev placeholder | Signs JWTs, file links, OTP hashes; derives encryption key — **required in production** |
| `ENV` | `development` | `development` / `test` / `production` |
| `FRONTEND_URL` / `CORS_ORIGINS` | `http://localhost:3000` | Allowed web origins (CSRF + CORS) |
| `COOKIE_SECURE` | `false` | Set `true` on HTTPS |
| `EMAIL_BACKEND` | `noop` | `noop`, `resend` or `smtp` |
| `RESEND_API_KEY` / SMTP settings / `EMAIL_FROM` | empty | OTP and notification email delivery |
| `OTP_DEMO_MODE` | `false` | Demo only: returns OTP for `@demo.onvora.app` accounts |
| `GOOGLE_CLIENT_ID` | empty | Enables Google sign-in |
| `AI_PROVIDER` | `rules` | `rules` (offline, deterministic) or `openai` / `openai_compatible` |
| `AI_API_KEY` / `AI_MODEL` / `AI_BASE_URL` | empty / `gpt-4o-mini` / OpenAI | Optional LLM |
| `MAX_UPLOAD_BYTES` | `10485760` | Upload limit (10 MB) |
| `REDIS_URL` | empty | Optional Redis URL for shared atomic rate limits across replicas (falls back to memory) |
| `MAX_JSON_BODY_BYTES` | `1048576` | Reject oversized JSON bodies before parsing |
| `BACKEND_URL` (frontend) | `http://127.0.0.1:8000` | Server-side target for `/api/*` and `/health*` rewrites; set at build time |

## Testing & quality gates

```bash
# Backend (needs PostgreSQL; tests use the onvora_test database)
cd backend
.venv\Scripts\python.exe -m ruff check app tests
.venv\Scripts\python.exe -m pytest tests -q
.venv\Scripts\python.exe -m alembic upgrade head
.venv\Scripts\python.exe -m alembic check

# Frontend
cd frontend
npm run lint
npm run typecheck
npm run build
```

- Override the test database with `TEST_DATABASE_URL` (CI uses a PostgreSQL 18 service container).
- The **43 backend tests** cover: bidding intelligence (received-bid-only math, tenant isolation,
  signals, counter-offers), JSON body limits, rate limiter behavior, money rounding and server totals,
  validators, reference codes, AI JSON
  grounding/schema validation, register/login/cookies, CSRF origin guard, refresh rotation/reuse
  detection, logout, password-change session invalidation, email OTP login/sign-up/attempt limits/resend
  cooldown, production OTP delivery gating and demo-account restriction, Google account creation/linking,
  role boundaries, tenant isolation between buyer organisations and vendors, deadline enforcement, lazy
  expiry, catalogue CRUD, verification review, invitations/roles, saved vendors, uploads, admin user
  status, AI extraction/drafting fallback, admin-only endpoints, audit tamper detection, request lifecycle
  guards and a complete buyer → vendor → award → contract → milestone → invoice → payment → review flow.
- CI (`.github/workflows/ci.yml`) runs backend lint, migration reversibility (`upgrade → check →
  downgrade base → upgrade`), tests, frontend lint, typecheck, production build and Docker image builds
  on every push and pull request to `main`. Dependabot groups minor/patch updates and ignores major bumps.

## Security

Highlights (details in [docs/SECURITY.md](docs/SECURITY.md)):

- Argon2id passwords; HS256 access JWT (30 min) in HttpOnly `SameSite=Lax` cookie or Bearer; opaque
  rotating refresh token (14 days, hashed in DB) with family reuse detection; `token_version`
  invalidates sessions on password change.
- Email OTP and Google flows share the same hardened session issuance; OTP codes are hashed and
  single-use, Google ID tokens are verified server-side against Google's tokeninfo endpoint with
  audience/issuer/verified-email/expiry checks.
- CSRF Origin/Referer guard on all cookie-authenticated mutations; strict credentialed CORS allowlist.
- Roles and tenant scope resolved from database memberships on every request; cross-tenant access returns `404`.
- Server-side `Decimal` money math; immutable quotation/contract version snapshots; idempotency keys on
  request creation and quote submission.
- Upload validation (extension, MIME, magic bytes, OOXML structure, size, EICAR signature), private
  database blobs, short-lived signed download links with sandbox CSP headers.
- SHA-256 hash-chained audit log with serialized appends and admin integrity verification.
- AI output validated with Pydantic schemas and grounded against input; deterministic fallback always
  available; AI never prices, awards, signs, invoices or pays.
- Security headers on API and web, HSTS in production, no-store on API responses, request IDs for tracing.

## Deployment

The live demo runs on **Render** using the repository's [`render.yaml`](render.yaml) Blueprint:

| Service | Type | Notes |
| --- | --- | --- |
| `onvora-web` | Node web service | `rootDir: frontend`, build `npm ci && npm run build`, start `npx next start -H 0.0.0.0 -p $PORT`, `BACKEND_URL=https://onvora-api.onrender.com` |
| `onvora-api` | Docker web service | `backend/Dockerfile`, runs `alembic upgrade head` then uvicorn, health `/health/ready`, env `DATABASE_URL` (Render Postgres), generated `SECRET_KEY`, `OTP_DEMO_MODE=true` for the demo |
| Database | Render Postgres 18 | Managed, TLS; free instance expires after ~30 days unless upgraded |

Steps to recreate from scratch:

1. Push `main` to GitHub.
2. Render → **New → Blueprint** → connect `BEunique564/Onvora` → provide `DATABASE_URL` (Render Postgres
   external URL or Neon) → **Apply**.
3. After each push, use **Manual Deploy → Deploy latest commit** on `onvora-api` and `onvora-web` (or
   enable auto-deploy in service settings). Optionally run `python -m app.seed` from the `onvora-api`
   Shell for demo data.
4. Add `GOOGLE_CLIENT_ID` and/or email provider env vars on `onvora-api` when enabling Google / real OTP
   delivery. Blueprint env changes are applied via **Manual sync → Approve**.
5. If you use a custom domain or another web host (Netlify/Vercel), update `BACKEND_URL` on the web
   service and `FRONTEND_URL`/`CORS_ORIGINS` on the API.

Full runbook, environment tables and troubleshooting: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Documentation

| Document | Contents |
| --- | --- |
| [docs/PRD.md](docs/PRD.md) | Product requirements and brand brief |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System design, request pipeline, state machines, matching, AI, passwordless identity, frontend architecture |
| [docs/DATABASE.md](docs/DATABASE.md) | All 45 tables, enums, relationships, indexes, migration workflow |
| [docs/API.md](docs/API.md) | Authentication (incl. OTP + Google), error envelope, full endpoint catalogue, example flows |
| [docs/SECURITY.md](docs/SECURITY.md) | Threat controls, tenant isolation, OTP/Google controls, AI safety, hardening checklist, limitations |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Architecture decision records (ADR-001..015) |
| [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) | Delivered phases and post-MVP roadmap |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Local, Docker and Render/Netlify/Vercel deployment runbook |
| [docs/SCALING.md](docs/SCALING.md) | Horizontal scaling, Redis rate limits, bidding engine, PWA/mobile optimisation and AI-agent security model |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Development setup, conventions, PR checklist |

## Known limitations (MVP)

- Google sign-in requires a client ID from your Google Cloud project (`GOOGLE_CLIENT_ID`); the app
  cannot create Google Cloud credentials on its own. The live demo currently enables Email OTP (demo
  accounts) and password sign-in until that variable is supplied.
- Real OTP email delivery requires an email provider (`resend` or `smtp`). Without one, only the
  `@demo.onvora.app` demo accounts can receive on-screen OTP codes on the demo deployment; other emails
  receive a clear configuration error rather than a silent failure.
- SMS OTP, passkeys and organisation SSO are not implemented.
- Single organisation per buyer account and single vendor admin role; no multi-org switching.
- Manual payment recording/confirmation; payment-gateway webhook table exists but no PSP integration.
- Rate limiting is in-process by default; set `REDIS_URL` for shared limits across multiple API replicas.
  No internet-facing platform is literally “unhackable” — see [docs/SCALING.md](docs/SCALING.md) for the
  implemented defense-in-depth and the operational hardening checklist.
- Live WebSocket/SSE reverse auctions and push notifications are roadmap items; current bidding is
  structured 1-to-1 quotation + negotiation with deterministic bid insights.
- Upload malware screening covers the EICAR signature only — add ClamAV/cloud scanning for untrusted
  public traffic.
- Contracts are in-app acknowledgements with a legal disclaimer, not a substitute for legal review or
  a qualified e-signature provider.
- AI requires an external API key for LLM mode; deterministic mode is the default.
- Free hosting tiers cold-start (Render web services) and Render free Postgres expires after ~30 days.

## Original work & licence

ONVORA is an original product: all copy, interface layouts, icons (lucide-react), illustrations, colour
system and code are original or permissively licensed. The marketplace theme is *inspired by* the
familiar patterns of Indian B2B directories (search-led discovery, category tiles, verified supplier
cards) but copies no third-party logo, name, artwork, layout or trade dress. Third-party product names
and marks mentioned in documentation belong to their respective owners.

[MIT](LICENSE) © 2026 ONVORA
