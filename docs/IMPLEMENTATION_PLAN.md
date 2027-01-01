# Implementation Plan & Status

This plan maps the product requirements (`docs/PRD.md`) to delivered modules. Status reflects the
current `main` branch: **all MVP phases listed below are implemented and tested**.

## Phase 0 — Foundations ✅

- [x] Monorepo layout (`backend/`, `frontend/`, `docs/`, `.github/`, Docker, Makefile)
- [x] FastAPI app factory, settings via pydantic-settings, error envelope, request IDs, security headers
- [x] PostgreSQL schema (45 tables) with reversible Alembic migrations (`0001_initial`, `0002_passwordless_identity`) and drift check
- [x] Next.js 16 + TypeScript + Tailwind 4 "Bharat Market" design system — an original, IndiaMART-inspired light B2B marketplace theme (marigold, deep navy, teal) with no third-party assets or trade dress
- [x] Local development docs, `.env.example` files, CI workflow, Dependabot, Docker Compose

## Phase 1 — Identity, organisations, vendors ✅

- [x] Email + password registration for buyer/vendor accounts; password policy
- [x] Login, HttpOnly cookie + Bearer access token, rotating refresh tokens with reuse detection
- [x] CSRF Origin/Referer guard for cookie-authenticated mutations
- [x] Buyer organisation onboarding (GSTIN/state/address validation) and org profile
- [x] Organisation members, invitations (hashed tokens, expiry), roles, removal guards
- [x] Vendor onboarding, profile, service locations, categories, catalogue CRUD
- [x] Vendor verification submission with private document upload; admin review workflow
- [x] Public vendor directory with contact details visible only to authenticated buyers
- [x] Saved vendors / shortlist for buyers
- [x] 16 seeded categories with specification templates

## Phase 2 — Requirement creation and discovery ✅

- [x] Mobile-first buyer home ("Smarter Procurement for a Stronger Business") with quick actions
- [x] Requirement composer: product/service, RFQ/RFP, specs, budget visibility, delivery location,
      deadline, attachments, visibility and bidding mode
- [x] AI requirement extraction from a short brief with deterministic fallback and editable preview
- [x] Draft save, validation, publish (status `draft → open`), close, cancel, lazy deadline expiry
- [x] Vendor discovery (`/opportunities`, `/vendor/opportunities`) with category/state/search filters
- [x] Direct vendor invitations and accept/decline responses
- [x] Explainable matching engine with admin-configurable weights and category overrides

## Phase 3 — Quotations, comparison, negotiation, award ✅

- [x] Vendor quote submission (line items, tax, charges, delivery, warranty, payment terms, validity,
      spec compliance, attachments) while request open and before deadline
- [x] Server-side Decimal totals; optional client totals verified (`QUOTE_TOTAL_MISMATCH`)
- [x] Immutable quotation versions on every revision; version history UI
- [x] Buyer quote comparison view with deterministic analysis and explicit trade-off explanations
      (no "cheapest = best" automation)
- [x] Negotiation threads: messages, clarifications, counter-offers with accept/decline/withdraw;
      accepting a counter-offer creates a new quotation version (`negotiated_adjustment`)
- [x] AI negotiation draft (editable, flagged as AI-drafted) with deterministic fallback
- [x] Award flow: atomic PO (`issued`), contract (`pending_signature`, v1 snapshot, legal disclaimer)
      and default delivery milestone
- [x] Audit trail for sensitive actions with tamper-evident hash chain and admin integrity check

## Phase 4 — Orders, contracts, milestones, invoices, payments, reviews, disputes ✅

- [x] Shared order pages for buyer and vendor with capability flags from the API
- [x] Contract signing (buyer then vendor → `active`) and contract version history
- [x] PO acknowledgement by vendor
- [x] Milestones: add, start, complete, buyer confirmation; all confirmed completes PO + contract
- [x] Invoice creation constraints (PO acknowledged/completed, valid due date, one per PO)
- [x] Buyer payment recording (≤ balance due) and vendor confirmation; invoice `partially_paid`/`paid`
- [x] Review once per completed PO; ratings shown only from real reviews
- [x] Disputes: raise (one active per PO), withdraw by raiser, admin resolve/reject
- [x] Buyer and vendor dashboards + analytics computed from real records
- [x] Notifications with deep links and read/read-all

## Phase 5 — Admin console ✅

- [x] Admin overview and navigation (`/admin`)
- [x] Verification queue with signed document access and approve/reject decisions
- [x] Dispute queue and resolution form
- [x] Finance view: invoices, payments and reconciliation totals
- [x] User directory and activate/suspend controls
- [x] Audit log explorer with filters and integrity verification card
- [x] Matching weight editor (default + category overrides, sum-to-100 validation)

## Phase 6 — Quality, security, delivery ✅

- [x] Backend test suite: 43 tests covering units, bidding intelligence, body limits, rate limiter,
      auth/security, email OTP, Google ID-token linking, CSRF, refresh reuse, tenant isolation,
      deadlines, AI validation/fallback, uploads, admin access, audit tamper detection and the complete
      buyer→vendor→payment→review lifecycle
- [x] Scale & hardening: Redis-backed atomic rate limiter (optional, auto-fallback), stateless API,
      JSON body limits, strict CSP/COOP/CORP/HSTS, PWA manifest, robots/sitemap, hot-path indexes and
      [docs/SCALING.md](SCALING.md)
- [x] Email OTP sign-in/sign-up (hashed single-use codes, expiry, attempt limit, resend cooldown) and
      Google Identity Services sign-in with server-side token verification
- [x] Marketplace landing page with live stats, category tiles, supplier cards, verified-supplier strip and
      buyer/seller journeys; light app-wide theme applied consistently to buyer, vendor and admin workspaces
- [x] Ruff lint clean; frontend ESLint, TypeScript check and production build clean
- [x] Browser walkthrough of buyer, vendor and admin journeys with zero console errors on fresh loads
- [x] Idempotent, clearly-labelled demo seed (`python -m app.seed`)
- [x] Dockerfiles (non-root, healthchecks, standalone Next build) and Docker Compose stack
- [x] GitHub Actions CI: backend lint/migrations/tests, frontend lint/typecheck/build, Docker builds
- [x] Render Blueprint (`render.yaml`: `onvora-api` Docker + `onvora-web` Next.js + Render Postgres), Netlify/Vercel alternatives, deployment guide, live demo at `https://onvora-web.onrender.com`
- [x] Documentation set: README, ARCHITECTURE, DATABASE, API, SECURITY, DECISIONS, DEPLOYMENT

## Post-MVP roadmap (not implemented)

| Area | Idea |
| --- | --- |
| Multi-org membership | Buyer user switching between organisations / departments |
| Vendor teams | Additional vendor roles (sales, finance, operations) |
| Payments | Payment gateway integration using `payment_provider_events` webhook ledger |
| Email | Verified email onboarding, digests, branded email templates |
| Sign-in | SMS OTP for mobile numbers, passkeys, organisation SSO |
| Scale | Background job queue for deadline expiry/email, read replicas, object storage, PgBouncer wiring, live reverse-auction WebSockets |
| Files | Object storage (S3/R2) backend behind the existing `documents` abstraction |
| Sourcing | Reverse auctions / live bidding events, multi-currency FX, 3-way matching (GRN) |
| Compliance | E-signature provider integration, GST e-invoice/e-way bill exports |
| Observability | OpenTelemetry traces, error tracking (Sentry), product analytics |
| Mobile | Installable PWA manifest is live; add push notifications and offline shell |
