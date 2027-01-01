# Scale, Bidding Intelligence, Mobile Performance & AI-Agent Security

This document explains how ONVORA scales, how the bidding/negotiation recommendation engine works,
what is optimised for phones and laptops, and how the platform defends its data against automated
(AI-agent) abuse. It also states clearly what is implemented today versus what requires additional
infrastructure.

> **Security honesty:** no internet-facing platform is literally “unhackable”. ONVORA uses defense in
> depth: short-lived credentials, hashed single-use OTPs, server-side tenant isolation, strict input
> validation, private files, rate limits, audit chains and hardened browser headers. Security is a
> continuous process — see [SECURITY.md](SECURITY.md).

---

## 1. Scalable architecture (implemented today)

| Layer | What ONVORA does now | How it scales horizontally |
| --- | --- | --- |
| Web (Next.js) | `/api/*` reverse proxy, standalone build, static assets | Stateless Node processes behind the host's load balancer / CDN; add more replicas or move to Vercel/Netlify/CDN |
| API (FastAPI) | Stateless JWT access tokens; sessions in PostgreSQL; no in-memory business state | Run multiple replicas behind any load balancer; no sticky sessions required |
| Rate limiting | In-process sliding window by default; **Redis-backed atomic Lua sliding window when `REDIS_URL` is set** (automatic fallback if Redis is down) | All replicas share counters via Render Key Value / Upstash / ElastiCache/Valkey |
| Database | PostgreSQL with composite indexes for discovery (`status, visibility, category_id`, deadline), quotations, negotiation threads, notifications and audit log | Scale vertically, add read replicas for analytics/reporting, and use PgBouncer in transaction mode when connection counts grow |
| Files | Private bytes in `document_blobs`, metadata in `documents`, HMAC-signed short-lived URLs | Swap the `files.py` storage helpers for S3/R2-compatible object storage with the same signed-URL contract |
| Background work | Lazy deadline expiry; in-process rate limits; synchronous workflow | Add a worker queue (Celery/RQ/Arq/BullMQ) for email, reminders, deadline sweeps and analytics rollups |
| Recommendations / matching | Deterministic, explainable scoring stored in `vendor_matches`; admin-configurable weights | Precompute match scores on publish/update or in a worker; add read replicas; add vector/embedding search only as an additional signal |
| Realtime (future live auction) | Standard request/response today; polling by React Query | Add WebSocket/SSE fan-out backed by Redis Pub/Sub or a managed realtime service for live bid tickers and 1-to-1 chat |

**Request body limits:** JSON request bodies are capped (`MAX_JSON_BODY_BYTES`, default 1 MB) before
parsing; multipart uploads use `MAX_UPLOAD_BYTES` (default 10 MB) plus framing allowance. Oversized
requests return the standard `413 PAYLOAD_TOO_LARGE` envelope.

**Readiness checks:** `/health/ready` verifies PostgreSQL connectivity. Rate limits carry
`Retry-After` seconds matching the limiter (not a fixed value).

**Connection pooling:** `DB_POOL_SIZE` / `DB_MAX_OVERFLOW` are configurable. On free/small instances keep
them modest (5/5); when running many API replicas use PgBouncer or a pooled managed endpoint.

**Deployment checklist for scale**

- [ ] Set `REDIS_URL` on the API and enable multiple replicas
- [ ] Use a pooled PostgreSQL endpoint (Render Postgres + PgBouncer / Neon pooler)
- [ ] Move private file blobs to object storage before large upload volume
- [ ] Add a worker for email and deadline sweeps
- [ ] Keep `/analytics` and dashboards on a read replica if traffic grows
- [ ] Add realtime bid/chat fan-out via WebSocket + Redis Pub/Sub only when needed

---

## 2. Bidding, 1-to-1 negotiation and recommendation engine

### What already works

- **Organisation posts requirements** (draft → published/open) with structured specifications,
  delivery location/deadline, budget visibility and public or invited-only visibility.
- **Vendors bid 1-to-1** against a requirement: quotations are unique per `(request, vendor)`, money is
  computed server-side with `Decimal`, and revisions create immutable `quotation_versions` snapshots.
- **Private 1-to-1 negotiation:** every quotation has its own negotiation thread; buyers and vendors
  exchange clarifications, messages and formal counter-offers (accept/decline/withdraw). Accepting a
  counter-offer creates a new quotation version (`negotiated_adjustment`). Vendors never see competitor
  bids or identities.
- **Explainable matching:** the matching engine ranks vendors for a requirement and opportunities for a
  vendor using category, specification, location, price, delivery and reliability factors; weights are
  admin-configurable and each match returns its breakdown.
- **Bid & negotiation intelligence** (`GET /api/v1/requests/{id}/bid-insights`, buyer only):
  - Computes lowest, highest, average and spread of **active bids received on this request only**.
  - Shows a **target reference** = lowest received bid and a **negotiation room** = average minus lowest.
  - Surfaces deterministic signals: no bids, single bid (low competition), spread ≥ 5%, within/above the
    buyer's own budget reference, pending counter-offers, deadline within 48 hours.
  - Recommends the next action and explicitly discloses that these are not market price estimates.
  - Never calls an LLM, so no number can be hallucinated. Tenant-scoped: another buyer gets `404`.

### InDrive/Amazon-like roadmap (requires more infrastructure)

| Capability | Design | Status |
| --- | --- | --- |
| Time-boxed reverse auction with live bid ticker | Add `auction_events`, auto-extension, WebSocket/SSE via Redis Pub/Sub; keep sealed-bid mode for confidential requests | Roadmap (schema/event design) |
| Buyer-proposed target price and vendor instant accept/counter | Buyer sets a target; vendors can accept or counter 1-to-1; all still versioned quotations | Partial: counter-offers already 1-to-1 |
| Personalised feed like Amazon/inDrive | Blend explainable match score with real behaviour signals (views, invites, win rate) in a precomputed ranking job | Matching engine exists; behavioural re-ranking is roadmap |
| Similar suppliers / cross-category recommendations | Co-award and category affinity computed from real `purchase_orders` and quotations | Roadmap |
| Notifications for bid changes | Push/WebSocket + email/push notifications | In-app notifications exist |

No recommendation feature may fabricate ratings, verification or market prices. Any new ranking must
stay explainable and grounded in stored records.

---

## 3. Mobile and laptop optimisation

- **Responsive by default:** mobile-first layouts, app-style bottom navigation on phones, collapsible
  desktop sidebar, responsive grids/cards, touch-sized 44px controls and horizontal-scroll tabs.
- **Installable PWA:** `app/manifest.ts` (`/manifest.webmanifest`) with standalone display, theme colour,
  icons and shortcuts (Post Requirement, Find Vendors, Orders, Login); `appleWebApp` metadata for iOS
  Add-to-Home-Screen.
- **SEO/discovery:** `robots.ts` and `sitemap.ts` expose the public marketplace pages while keeping
  authenticated dashboards out of crawlers.
- **Fast pages:** Next.js App Router with server-rendered shells, React Query caching/stale times,
  request-scoped rewrites, font `display=swap`, no heavy image assets, skeleton loaders instead of
  blocking spinners and single-flight token refresh.
- **CSP + browser hardening:** strict Content-Security-Policy allow-listing self, Google Identity
  Services and Google Fonts; `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, permissions
  policy, HSTS, COOP `same-origin-allow-popups` for Google popup sign-in and CORP same-origin.
- **Next-step budgets:** keep client JS route chunks small, lazy-load heavy vendor/admin views only if
  bundle size grows, and measure Core Web Vitals on real devices before adding large chart libraries.

---

## 4. Security against AI agents and automated abuse

AI agents are simply fast, scriptable clients — they get no special trust. ONVORA assumes every request
may be automated and hostile.

| Threat | Control |
| --- | --- |
| Credential stuffing / brute force | Per-IP + per-email sliding-window limits (Redis-shared when configured), account lockout, Argon2id, dummy-hash timing equalisation |
| OTP flooding / enumeration | 30s resend cooldown, 5 attempts/code, single-use hashed codes, 10-min TTL, per-IP/email limits; production codes are only returned for restricted demo accounts when `OTP_DEMO_MODE=true` |
| Token theft / replay | HttpOnly `SameSite=Lax` Secure cookies, 30-min access JWT, rotating refresh tokens with family reuse detection, `token_version` invalidation on password change |
| CSRF / cross-origin abuse | Origin/Referer guard on every cookie-authenticated mutation, strict credentialed CORS allow-list |
| Tenant / data probing | Permission bundles resolved from DB memberships on every request; cross-tenant IDs return 404 |
| AI prompt injection via requirement text | AI helper prompts treat user content as data; LLM output must pass strict JSON schema + grounding checks; deterministic fallback on any error; AI never awards, signs, invoices, pays or invents prices |
| AI-generated abuse / scraping | Auth required for private endpoints, strict response schemas, rate limits, no public listing of buyer requirements; upload validation (type, magic bytes, OOXML, size, EICAR) |
| Oversized / malformed payloads | JSON body limit, Pydantic validation, 413/422 error envelopes, request IDs for tracing |
| XSS / clickjacking / MIME sniffing | Next.js CSP, frame denial, nosniff, referrer policy, React escaping; signed document downloads use `Content-Security-Policy: sandbox` |
| Tampering with financial/audit records | Server-side money math, immutable quotation/contract versions, SHA-256 hash-chained audit log with admin integrity check |
| Secret leakage | `.env*` ignored; secrets only in host env; `SECRET_KEY` generated per environment; private blobs have no public URLs |

**Operational hardening still recommended for a high-value production deployment**

1. Put the API behind a WAF/CDN with bot-management rules and a global per-IP ceiling.
2. Configure `REDIS_URL` so rate limits survive across replicas and restarts.
3. Add a real malware scanner (ClamAV/cloud) before accepting untrusted public uploads at scale.
4. Enable managed Postgres backups, point-in-time recovery and least-privilege DB roles.
5. Add MFA for admin accounts and SSO for enterprise buyers.
6. Add centralised logging, alerting and anomaly detection (e.g. spikes in OTP/login/AI calls).
7. Conduct periodic third-party penetration testing and dependency scanning; rotate `SECRET_KEY` and
   provider API keys on a schedule.
8. For AI features, keep API keys server-side only and apply per-user AI quotas (already rate-limited).
