# Security Model

ONVORA handles commercial data (pricing, quotations, contracts, invoices) and identity documents. This
document describes the controls implemented in the codebase, the deployment hardening checklist and
known limitations of the MVP.

## 1. Authentication

| Control | Implementation |
| --- | --- |
| Password storage | Argon2id hashes (`argon2-cffi`, time_cost=2, memory_cost=64 MiB, parallelism=2). Rehash on next login when parameters change |
| Email OTP | 6-digit CSPRNG code, stored only as a SHA-256 HMAC keyed with `SECRET_KEY`, 10-minute TTL, 5 attempts, single-use, 30-second resend cooldown, per-IP and per-email rate limits. Only the newest challenge per email is valid. OTP/Google-only accounts receive a random, never-disclosed password hash |
| Google sign-in | Google Identity Services ID token verified server-side against Google's tokeninfo endpoint: `aud` must equal `GOOGLE_CLIENT_ID`, `iss` must be Google, `email_verified` must be true and `exp` must be in the future. Identity is linked by Google `sub` in `oauth_accounts`; an existing unlinked account is matched only by verified email |
| Password policy | Minimum 10 characters with upper, lower and digit; validated server-side and mirrored in the UI |
| Access token | HS256 JWT, 30-minute TTL, `iss=onvora`, `typ=access`, `sub` user id, `ver` token version, `jti`. Secret from `SECRET_KEY` |
| Refresh token | Opaque 48-byte random token, stored only as SHA-256 hash, 14-day TTL, rotated on every refresh |
| Refresh reuse detection | Each token belongs to a `family_id`. Presenting an already-rotated token revokes the whole family (`refresh_tokens.revoked_at`) |
| Session invalidation | Changing password increments `users.token_version`; all access tokens with an older `ver` are rejected. Logout revokes the refresh token and clears cookies |
| Cookie flags | `HttpOnly`, `SameSite=Lax`, `Path=/` (access) / `/api/v1/auth` (refresh), `Secure` when `COOKIE_SECURE=true` (required in production) |
| First-party delivery | Browser calls the Next.js origin; `/api/*` is rewritten to the API, avoiding cross-site cookie issues |
| Brute-force protection | Sliding-window rate limits on login per IP (30/5 min) and per email (10/5 min), registration (10/h), password change (10/h) |
| Token storage in browser | Never `localStorage`/`sessionStorage`; tokens are only in HttpOnly cookies. API clients may use `Authorization: Bearer` |
| Inactive users | `users.is_active=false` rejects authentication immediately |

**CSRF.** Cookie-authenticated mutations (`POST`, `PATCH`, `PUT`, `DELETE`) must carry an `Origin`
(or `Referer`) equal to an allowed web origin (`CORS_ORIGINS` / `FRONTEND_URL`). Missing or mismatched
origins return `403 CSRF_FAILED`. Bearer-token requests are not vulnerable to CSRF and are exempt.
`CSRF_PROTECT=true` by default and must never be disabled in production.

**CORS.** Credentialed CORS is limited to `CORS_ORIGINS`. Wildcard origins are never used.

## 2. Authorisation and tenant isolation

- **Roles resolved from the database on every request** from `organisation_members` and
  `vendor_members`; the client never supplies its organisation id, vendor id, role or permissions.
- **Buyer roles:** `org_admin` (manage organisation, invite/remove members, award, confirm milestones,
  record payments, review, raise disputes) and `org_member` (create/edit/publish requests, invite
  vendors, view quotes, compare, negotiate, view orders, raise disputes).
- **Vendor role:** `vendor_admin` for all vendor operations within the user's own vendor.
- **Admin scopes:** `owner`, `verification`, `support`, `disputes`, `finance` gate each admin route via
  `ADMIN_SCOPE_PERMISSIONS`; admin accounts cannot use buyer/vendor party endpoints.
- **Tenant scoping:** every buyer query filters by the resolved `organisation_id`; vendor queries filter
  by the resolved `vendor_id` or by public/invited request visibility. Cross-tenant IDs return `404`.
- **Quote confidentiality:** vendors only ever see their own quotations. Request owners see all quotes
  for their own request. No endpoint exposes competitor pricing, bid counts or identities to vendors.
- **Document access:** `GET /documents/{id}/link` runs `can_access_document` (uploader, owning
  organisation/vendor, invited vendor, counterparty to the negotiation/order, or admin with the matching
  scope). Downloads require a valid HMAC-signed token; guessing a document UUID is not enough.
- **Admin verification documents** are streamed only through the scoped admin endpoint, which returns a
  short-lived signed URL.

Tests in `backend/tests/test_tenant_isolation.py` and `test_auth_security.py` assert these boundaries:
cross-organisation reads/writes, vendor-to-vendor quotation access, unrelated vendor order/dispute
access, admin-only endpoints and role escalation attempts.

## 3. Data protection

- **Transport & browser hardening:** HTTPS is terminated at the hosting platform (Render/Netlify/Vercel).
  Production sets `COOKIE_SECURE=true`; API middleware adds HSTS in production and `Cache-Control:
  no-store` on API responses. Next.js sends a strict `Content-Security-Policy` (self + Google Identity
  Services + Google Fonts only), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy`, `Permissions-Policy`, HSTS, COOP `same-origin-allow-popups` (Google popup sign-in)
  and CORP. JSON bodies over `MAX_JSON_BODY_BYTES` are rejected with `413`; uploads remain bounded by
  `MAX_UPLOAD_BYTES`.
- **Sensitive columns:** PAN is encrypted at rest with Fernet (`ENCRYPTION_KEY`, derived from
  `SECRET_KEY` when unset). Verification documents record only masked numbers.
- **Private files:** uploads are stored as `BYTEA` in `document_blobs`; there are no public buckets or
  static file paths. Download responses force `Content-Disposition: attachment` and
  `Content-Security-Policy: sandbox`, and set `X-Content-Type-Options: nosniff`.
- **Upload validation:** extension allowlist (PDF, JPG/JPEG, PNG, DOCX, XLSX), declared content-type
  check, magic-byte sniffing, ZIP/OOXML structure check, filename sanitisation, size limit
  (`MAX_UPLOAD_BYTES`, default 10 MB), SHA-256 checksum and EICAR malware test-signature detection.
- **Audit logging:** sensitive actions append to `audit_logs` with actor, role, tenant, entity, IP, user
  agent and metadata. Rows are hash-chained (`prev_hash` + canonical JSON → `event_hash`) and serialised
  through `audit_chain_state`; `/admin/audit/integrity` verifies the chain and detects tampering,
  deletion gaps or reordering.

## 4. Financial integrity

- Money is `NUMERIC(14, 2)` and computed exclusively on the server with `Decimal` and
  `ROUND_HALF_UP`. Client totals are optional, verified if sent, and rejected on mismatch
  (`QUOTE_TOTAL_MISMATCH`).
- Quotations are one per `(request, vendor)`; revisions create immutable `quotation_versions`
  snapshots. Contract versions are snapshotted in `contract_versions`.
- Payments cannot exceed the invoice outstanding balance; invoice status derives from confirmed payments.
  Recorded and confirmed payments both reduce the displayed balance due.
- Every state transition validates the previous state and actor capability in a transaction; audit
  and notification rows are committed atomically with the business change.
- `Idempotency-Key` prevents duplicate request creation and duplicate quote submission on retries.

## 5. AI safety

- Deterministic rules engine is the default and always available. LLM usage is opt-in via
  `AI_PROVIDER=openai|openai_compatible` + `AI_API_KEY`.
- LLM requests send only the text needed for the task; prompts instruct the model to treat input as data
  and to avoid inventing facts. Responses must be JSON and pass Pydantic schema validation
  (`LLMExtraction`, `LLMAnalysis`, `LLMDraft`) plus grounding checks (numbers/quotes must appear in
  source text). Any error or timeout falls back to rules and logs `status=fallback` in
  `ai_agent_sessions`.
- Budget and deadline extraction is deterministic, never delegated to the LLM.
- AI cannot create binding commitments: it cannot submit quotes, accept counter-offers, award, sign
  contracts, issue invoices or move money. Drafted negotiation messages are editable and clearly marked
  `is_ai_drafted`, sent only by an explicit user action.
- AI output never invents prices, market benchmarks, ratings or verification claims. Comparison
  analytics are computed deterministically from stored quotations.

## 6. Secrets and configuration

- Copy `.env.example` → `.env` (backend) and `.env.local` (frontend). Never commit `.env*` files
  (`.gitignore` excludes them; only `.env.example` is tracked).
- `SECRET_KEY` is mandatory in production and must be a random 64+ character value
  (`python -c "import secrets; print(secrets.token_urlsafe(64))"`). Render Blueprint generates it.
- `ENV=production`, `COOKIE_SECURE=true`, `CSRF_PROTECT=true`, `FRONTEND_URL` and `CORS_ORIGINS` set to
  the exact HTTPS web origin.
- Rotating `SECRET_KEY` invalidates sessions and previously issued file links; rotating `ENCRYPTION_KEY`
  makes existing encrypted PAN values unreadable unless re-encrypted first.
- Demo credentials (`OnvoraDemo#2026`) are public by design for the demo environment. Do not seed demo
  data into a production database holding real customers; change `DEMO_SEED_PASSWORD` for private demos.

## 7. Deployment hardening checklist

- [ ] `ENV=production`, `COOKIE_SECURE=true`, `CSRF_PROTECT=true`, `RATE_LIMIT_ENABLED=true`
- [ ] Strong random `SECRET_KEY`; optional dedicated `ENCRYPTION_KEY`
- [ ] `DATABASE_URL` uses TLS (`sslmode=require`, default for Render/Neon)
- [ ] `FRONTEND_URL` and `CORS_ORIGINS` contain only the real HTTPS frontend origin(s)
- [ ] Database backups / recovery enabled on the hosting plan
- [ ] Email delivery configured for real OTP login (`EMAIL_BACKEND=resend` or `smtp` + sender/keys) and `OTP_DEMO_MODE=false`
- [ ] `GOOGLE_CLIENT_ID` set and `https://<web-origin>` listed under Authorized JavaScript origins
- [ ] Demo seed NOT run on production data; if used for a public demo, keep records labelled `[DEMO DATA]` and restrict `OTP_DEMO_MODE` to the demo deployment only
- [ ] Platform build logs and `/api/docs` reviewed before sharing the URL publicly

## 8. Known limitations (MVP)

- Rate limiting uses the in-process store by default; set `REDIS_URL` for shared atomic limits across
  replicas (automatic fallback if Redis is unreachable). Add an edge WAF/bot-management layer for
  hostile internet-scale traffic.
- Transactional email is optional; in-app notifications are always recorded. Email OTP requires an email provider (`resend` or `smtp`), except on demo deployments where `OTP_DEMO_MODE=true` returns codes only for `@demo.onvora.app` accounts.
- Google sign-in requires a Google Cloud OAuth client ID supplied via `GOOGLE_CLIENT_ID`; without it the API returns `503 GOOGLE_NOT_CONFIGURED` and the UI directs users to OTP or password sign-in.
- Payment gateway webhooks are modelled (`payment_provider_events`) but payments are recorded manually
  by the buyer and confirmed by the vendor.
- Malware screening detects the EICAR test signature only; integrate ClamAV or a cloud scanning service
  before accepting untrusted public uploads at scale.
- Contract signing is an in-app acknowledgement with an explicit legal disclaimer; it is not a
  substitute for qualified e-signature or legal review.
- Admin accounts are created by seeding/ops tooling; there is no public admin signup (by design).
- Demo seed password is documented publicly; rotate or omit demo accounts in non-demo production.

## 9. Reporting a vulnerability

Please do **not** open a public issue for security problems. Contact the maintainers privately (for
example via GitHub security advisories on this repository) with steps to reproduce, impact and any
suggested mitigation. We aim to acknowledge reports within a few business days.
