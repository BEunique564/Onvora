# Architecture Decision Record (ADR) log

Short records of the choices that shape ONVORA. New decisions should be appended with date, context,
decision and consequences.

---

## ADR-001 — Synchronous SQLAlchemy 2.0 + psycopg 3

**Context.** The MVP is a transactional procurement workflow dominated by multi-table writes (award →
PO + contract + milestone + audit + notifications). FastAPI runs sync `def` endpoints in a threadpool.

**Decision.** Use sync SQLAlchemy 2.0 sessions with psycopg 3 and Alembic migrations. Keep one session
per request and commit once per service operation so audit logs share the business transaction.

**Consequences.** Simple, debuggable transactions and predictable locking with `SELECT … FOR UPDATE`;
no async driver complexity. Throughput is adequate for an MVP; async can be introduced per-route later.

---

## ADR-002 — PostgreSQL-only data types

**Context.** Money correctness, UUID keys, structured AI payloads and transactional integrity matter.

**Decision.** Target PostgreSQL 16+ exclusively. Use `Uuid` primary keys, `Numeric(14, 2)` for money,
`Numeric(14, 3)` for quantities, `JSONB` for flexible structures, timezone-aware timestamps, and
`VARCHAR + CHECK` enums (via SQLAlchemy `Enum(native_enum=False, create_constraint=True)`).

**Consequences.** CHECK-constrained enums are easy to evolve with ordinary migrations and avoid
Postgres `ALTER TYPE` pain. SQLite is not supported. `alembic check` must report no drift.

---

## ADR-003 — JWT access token + rotating opaque refresh tokens

**Context.** The UI is a Next.js app served on a different origin than the API. Third-party cookies
are unreliable, and tokens in `localStorage` are exposed to XSS.

**Decision.** Deliver a 30-minute HS256 access JWT in an `HttpOnly`, `SameSite=Lax`, `Secure` (in
production) cookie named `onvora_access`, also accepting `Authorization: Bearer` for API clients.
Issue a 14-day opaque refresh token stored hashed (`sha256`) in `refresh_tokens`, scoped to the cookie
path `/api/v1/auth`, rotated on every refresh, with refresh-token-family reuse detection that revokes
the family. Next.js rewrites `/api/*` to the backend so the browser sees cookies as first-party.
Changing a password bumps `users.token_version`, invalidating all existing access tokens.

**Consequences.** No tokens in JavaScript-readable storage. Cookie-authenticated mutations need CSRF
protection: an Origin/Referer allowlist check on every non-GET request (`CSRF_PROTECT=true`).
Bearer-token clients are exempt because browsers do not attach Authorization headers automatically.

---

## ADR-004 — Server-side money math with Decimal

**Decision.** Compute line subtotals, tax, totals and payment balances on the server using `Decimal`
with `ROUND_HALF_UP`. Client-supplied totals are optional and verified; mismatches fail with
`QUOTE_TOTAL_MISMATCH`. The quote form shows a preview but omits totals from the request payload.

**Consequences.** No floating-point drift; one source of truth for commercial values. UI previews may
differ by a rupee only through display rounding and never become the stored number.

---

## ADR-005 — Immutable quotation and contract versions

**Decision.** `quotations` holds the current authoritative projection; every submit, revise or accepted
counter-offer writes an immutable snapshot row to `quotation_versions` with an incremented
`version_number`. Contracts likewise snapshot `contract_versions` (v1 on award, new rows on change).
Counter-offer acceptance creates a new quotation version with `change_reason=negotiated_adjustment`.

**Consequences.** Full negotiation history is auditable by both parties and admins. Storage grows with
revisions, which is acceptable and intentional.

---

## ADR-006 — Private documents in database blobs with signed URLs

**Context.** Free managed object storage adds another service and credential surface. Document volume
in the MVP is small (PDF/images/Office files up to 10 MB).

**Decision.** Store bytes in `document_blobs`, metadata in `documents`. Authorisation happens when
issuing a link (`GET /documents/{id}/link`); downloads use `GET /files/{id}/download?token=` with an
HMAC-SHA256 signed token containing document id, nonce and expiry (default 300 s). Responses use
`Content-Disposition: attachment` and `Content-Security-Policy: sandbox`. Uploads are validated by
extension, declared type, magic bytes, ZIP structure (OOXML) and an EICAR signature check.

**Consequences.** No public buckets and no unsigned URLs. Database size grows with attachments; moving
`DocumentBlob` storage to S3/R2 later only requires changing `store_document`/download serving.

---

## ADR-007 — Deterministic AI with validated LLM enhancement

**Decision.** All AI features work without an API key through a rules engine. When `AI_PROVIDER` is
`openai` or `openai_compatible`, the LLM output must parse as JSON and pass strict Pydantic validation
plus grounding checks (numbers, quotes). Any failure falls back to rules and records `status=fallback`
in `ai_agent_sessions`. Budgets and deadlines are always parsed deterministically. AI never invents
market prices, ratings or vendor facts; comparison analytics are deterministic.

**Consequences.** The product is fully demonstrable offline. LLM cost and unreliability cannot break
core flows. AI is advisory only; awards, contracts, invoices and payments require explicit human action.

---

## ADR-008 — State machines enforced in services, lazy deadline expiry

**Decision.** Request, quotation, PO, contract, milestone, invoice, payment, review and dispute
transitions are validated in service functions. Deadline expiry for open requests is evaluated lazily
when requests are read or quoted against, avoiding a mandatory background worker. Deadlines compare
UTC timestamps from the database/clock helper.

**Consequences.** No scheduler required for correctness. A future cron job could pre-expire rows for
reporting, but it is not needed for enforcement. A test-only clock helper can simulate deadline passage.

---

## ADR-009 — Audit log hash chain with serialized appends

**Decision.** Every sensitive action appends an `audit_logs` row with `seq`, `prev_hash`, canonical
JSON metadata and `event_hash = sha256(prev_hash + "|" + canonical_payload)`. A one-row
`audit_chain_state` table locked with `SELECT … FOR UPDATE` serialises concurrent appends.

**Consequences.** Tampering, deletion or reordering of audit rows is detectable via
`GET /admin/audit/integrity`. Appends serialise on one row, which is fine for MVP write volumes.

---

## ADR-010 — In-process rate limiting for the MVP

**Context.** The PRD lists Redis as optional. Login and AI endpoints need abuse protection.

**Decision.** Implement a thread-safe sliding-window limiter keyed by IP/subject. Enable/disable via
`RATE_LIMIT_ENABLED`. For multiple API instances, replace the backing store with Redis using the same
interface (`check(key, limit, window_seconds)`).

**Consequences.** Zero extra infrastructure locally and on free single-instance hosting. Limits are
per process; document this when scaling horizontally.

---

## ADR-011 — Next.js rewrite proxy for API and cookies

**Decision.** The browser always calls the web origin (`/api/v1/...`). `next.config.ts` rewrites
`/api/:path*`, `/health`, `/health/:path*` to `BACKEND_URL`. The backend keeps CORS configured for
direct access from allowed origins.

**Consequences.** Auth cookies are first-party on any host (localhost, Netlify, Vercel, Docker). The
web server must be able to reach `BACKEND_URL` at build/runtime. CSRF Origin checks use the web origin,
which is present in `CORS_ORIGINS`/`FRONTEND_URL`.

---

## ADR-012 — Admin scopes and single-role accounts

**Decision.** `users.account_type` is one of `buyer`, `vendor`, `admin`. Admins further carry an
`admin_scope` (`owner`, `verification`, `support`, `disputes`, `finance`) gating sections of
`/admin/*`. Buyers belong to one organisation in the MVP with `org_admin` or `org_member` roles.
Vendors have one vendor organisation per account with `vendor_admin` role. Roles are resolved from
membership tables on every request, never trusted from tokens or client payloads.

**Consequences.** Simple mental model and secure defaults. Multi-org buyer accounts and vendor team
roles are natural extensions (already modelled as membership tables).

---

## ADR-013 — Demo seed is explicit, idempotent and labelled

**Decision.** `python -m app.seed` creates demo accounts, organisations, vendors, categories,
requests, quotes, orders, an invoice, a review and verifications. Every free-text record is prefixed
`[DEMO DATA]`. Re-running without `--reset-demo` exits when the demo admin exists.

**Consequences.** Public demo environments are safe to expose with clearly labelled sample data and no
invented ratings or verification claims. Production should not run the seed unless intended as a demo.

---

## ADR-014 — Free-tier production topology

**Decision.** Primary documented topology is Netlify (Next.js runtime) + Render Docker web service +
Render Postgres / Neon. Vercel (Next.js) + Render (API) + Neon is supported and documented as an
alternative. Vercel Serverless Python is not used because the API uses sync SQLAlchemy pooling.

**Consequences.** Free tiers can spin down (Render web service cold start ~50 s) and Render free
Postgres expires after 30 days unless upgraded. Re-deploying uses GitHub integration or
`vercel --cwd frontend --prod`. All secrets stay in host environment variables; `SECRET_KEY` is
generated per environment.
