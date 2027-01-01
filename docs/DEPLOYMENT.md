# Deployment Guide

ONVORA deploys as three managed pieces — all available on free tiers:

| Tier | What | Primary host (live demo) | Repo location |
| --- | --- | --- | --- |
| Web | Next.js 16 app (SSR + `/api/*` proxy) | **Render Node web service** (`onvora-web`) | `frontend/` |
| API | FastAPI + uvicorn in Docker | **Render Docker web service** (`onvora-api`) | `backend/` |
| DB | PostgreSQL 16+ | **Render Postgres** free instance (or Neon) | managed service |

**Live deployment:** web <https://onvora-web.onrender.com> · API <https://onvora-api.onrender.com> ·
Swagger UI <https://onvora-api.onrender.com/api/docs>.

The browser only ever talks to the web origin. The Next.js server proxies `/api/*` to `BACKEND_URL`,
which keeps authentication cookies first-party and avoids cross-site cookie blocking.

```
Browser ──HTTPS──► onvora-web.onrender.com (Next.js) ──HTTPS──► onvora-api.onrender.com (FastAPI) ──TLS──► Render Postgres
```

`render.yaml` at the repository root declares both web services, so the entire stack can be recreated
from GitHub with Render Blueprint. Netlify and Vercel remain supported alternatives for the web tier.

---

## 1. Local development

### Prerequisites

- Python 3.11+ (3.11 tested), Node.js 20.9+ (22 recommended), PostgreSQL 16+ running locally
- Optional: Docker Desktop for the Compose stack

### Database

Create a local database and role (adjust to your install):

```sql
CREATE USER onvora WITH PASSWORD 'onvora';
CREATE DATABASE onvora OWNER onvora;
CREATE DATABASE onvora_test OWNER onvora;
```

The default `DATABASE_URL` uses port **55432** with trust auth. For a throwaway local cluster on that port:

```bash
initdb -D /tmp/onvora-pg -U onvora --auth=trust
pg_ctl -D /tmp/onvora-pg -o "-p 55432 -c listen_addresses=127.0.0.1" start
createdb -h 127.0.0.1 -p 55432 -U onvora onvora
createdb -h 127.0.0.1 -p 55432 -U onvora onvora_test
```

### Backend

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
Copy-Item .env.example .env          # then edit DATABASE_URL if needed
alembic upgrade head
python -m app.seed                   # optional: clearly-labelled demo data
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

API docs: <http://127.0.0.1:8000/api/docs> · health: <http://127.0.0.1:8000/health/ready>

In local development (`ENV=development`) with `EMAIL_BACKEND=noop`, requesting an email OTP returns a
`demo_code` in the API response and shows it on the login screen so no inbox is needed.

### Frontend

```powershell
cd frontend
npm ci
Copy-Item .env.example .env.local
npm run dev
```

Open <http://localhost:3000>. Sign in with a demo account (one-click buttons on `/login`), email OTP,
or Google when `GOOGLE_CLIENT_ID` is configured.

---

## 2. Docker Compose (single command)

```bash
docker compose up --build -d
docker compose exec backend python -m app.seed   # optional demo data
```

- Web: <http://localhost:3000>
- API: <http://localhost:8000> (docs at `/api/docs`)
- Postgres: internal `db:5432`, persisted in the `onvora_pgdata` volume
- The backend container applies `alembic upgrade head` before starting uvicorn
- The frontend image is built with `BACKEND_URL=http://backend:8000`; rebuild it if the API URL changes

Stop with `docker compose down` (add `-v` to wipe the database volume).

---

## 3. Production on Render (API + web + Postgres)

`render.yaml` is a Blueprint for both the API and the web app. Pushing to `main` makes the new commit
available; use **Manual Deploy → Deploy latest commit** on each service (or enable auto-deploy in the
service settings). Blueprint configuration/env changes are applied with **Manual sync → Approve**.

### 3.1 Push the repository

```bash
git push origin main
```

### 3.2 PostgreSQL

**Option A — Render Postgres (free):**

1. Render Dashboard → **New → Postgres** → name `onvora-db`, region Oregon (or closest), PostgreSQL 18,
   Free plan.
2. Copy the **External Database URL** (used by `DATABASE_URL`).
3. Render free Postgres instances expire after ~30 days unless upgraded. For a longer-lived free
   database use Neon.

**Option B — Neon (free):** create a project at <https://console.neon.tech> and copy the connection
string (`postgresql://user:password@host/dbname?sslmode=require`). The backend normalises `postgres://`
and `postgresql://` URLs to `postgresql+psycopg://` automatically.

### 3.3 Blueprint (API + web)

1. Render Dashboard → **New → Blueprint** → connect `BEunique564/Onvora` on branch `main`.
2. Render reads `render.yaml` and proposes two services:
   - **`onvora-api`** — Docker web service built from `backend/Dockerfile`; runs `alembic upgrade head`
     then uvicorn on `$PORT`; health check `/health/ready`.
   - **`onvora-web`** — Node web service from `frontend/`; build `npm ci && npm run build`, start
     `npx next start -H 0.0.0.0 -p $PORT`, health check `/login`, env `BACKEND_URL=https://onvora-api.onrender.com`.
3. Fill the variable marked `sync: false` on `onvora-api`:

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | Render Postgres external URL or Neon URL (include `?sslmode=require` if not already present) |

   `FRONTEND_URL` and `CORS_ORIGINS` default to `https://onvora-web.onrender.com` in the Blueprint — update
   them if you attach a custom domain. `SECRET_KEY` is generated by Render.
4. Apply. Wait for `/health/ready` on the API and `/login` on the web app. Note the URLs:
   `https://onvora-api.onrender.com` and `https://onvora-web.onrender.com`.
5. Optional demo seed (only for demo environments): Render service **onvora-api → Shell** →
   `python -m app.seed`.

Resulting API environment:

| Key | Example / notes |
| --- | --- |
| `ENV` | `production` |
| `PORT` | injected by Render |
| `DATABASE_URL` | `postgresql://user:pass@host/db?sslmode=require` |
| `SECRET_KEY` | generated by Render |
| `FRONTEND_URL` | `https://onvora-web.onrender.com` |
| `CORS_ORIGINS` | `https://onvora-web.onrender.com` |
| `COOKIE_SECURE` / `CSRF_PROTECT` / `RATE_LIMIT_ENABLED` | `true` |
| `AI_PROVIDER` | `rules` (or `openai` + `AI_API_KEY` + `AI_MODEL`) |
| `EMAIL_BACKEND` | `noop` for demo; `smtp` or `resend` for real OTP email |
| `OTP_DEMO_MODE` | `true` ONLY on demo deployments: OTP codes returned only for `@demo.onvora.app` accounts |
| `GOOGLE_CLIENT_ID` | Set manually in Render → Environment to enable Google sign-in |
| `ACCESS_TOKEN_TTL_MINUTES` / `REFRESH_TOKEN_TTL_DAYS` | `30` / `14` |
| `FILE_URL_TTL_SECONDS` / `MAX_UPLOAD_BYTES` | `300` / `10485760` |

**Enabling Google sign-in**

1. Google Cloud Console → **APIs & Services → Credentials → Create credentials → OAuth client ID →
   Web application**.
2. Authorized JavaScript origins: `https://onvora-web.onrender.com` (and `http://localhost:3000` for
   local development).
3. Copy the client ID to the `GOOGLE_CLIENT_ID` environment variable on the Render API service. No
   frontend rebuild is needed: the web app reads `google_enabled` and the client ID from
   `GET /api/v1/meta/config` at runtime.
4. (Optional) add the same client ID to `backend/.env` for local testing. With no client ID the Google
   button guides users to email OTP or password sign-in.

**Enabling real OTP email delivery**

Set `EMAIL_BACKEND=resend` + `RESEND_API_KEY` + a verified `EMAIL_FROM` sender, or `EMAIL_BACKEND=smtp`
plus `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `EMAIL_FROM`. Then set
`OTP_DEMO_MODE=false`. Emails with no configured provider return `503 EMAIL_NOT_CONFIGURED` for OTP
requests (outside demo accounts) — no silent failure.

### 3.4 Verify the deployment

1. `GET https://onvora-api.onrender.com/health/ready` → `{"status":"ready","database":"ok"}`.
2. `GET https://onvora-web.onrender.com/` loads the marketplace landing page; `/vendors` lists suppliers.
3. Sign in at `/login` with a demo account; verify `onvora_access` and `onvora_refresh` cookies are set
   on the **web** origin with `HttpOnly`, `Secure`, `SameSite=Lax`.
4. Try **Email OTP** with `buyer@demo.onvora.app` on the demo deployment — the one-time code is shown
   on screen (demo mode) and sign-in succeeds.
5. Walk through buyer publish → vendor quote → buyer compare/negotiate/award → contract sign → PO
   acknowledge → milestone → invoice → payment → review.
6. Admin login → `/admin` → Audit integrity card shows a valid chain.

> Render free web services spin down after inactivity; the first request may take ~30–60 seconds.
> After pushing to `main`, trigger **Manual Deploy → Deploy latest commit** on each service (or enable
> auto-deploy); Blueprint configuration/env changes need **Manual sync → Approve** in the Blueprint page.

---

## 4. Alternative web hosts (Netlify / Vercel)

The web app is a standard Next.js 16 app; point `BACKEND_URL` at the Render API and add the resulting
web origin to the API's `FRONTEND_URL` and `CORS_ORIGINS`.

**Netlify:** the repository root `netlify.toml` sets base `frontend`, build `npm run build`, Node 22 and
publishes `.next`. Import `BEunique564/Onvora` in Netlify and set `BACKEND_URL`. Netlify's Next.js
runtime builds the app; if your Netlify team has no deploy credits on the free plan, use Render (below)
or Vercel instead.

**Vercel:** set the project root to `frontend`, framework Next.js, add `BACKEND_URL`, deploy with
`vercel --prod` or via the dashboard, then update `FRONTEND_URL`/`CORS_ORIGINS` on the API.

If the web app runs on another host, `render.yaml` can simply be trimmed to only the `onvora-api`
service, or set `onvora-web`'s `BACKEND_URL` and the API's origins accordingly.

---

## 5. Environment variables reference

### Backend (`backend/.env` / host env)

| Variable | Default | Notes |
| --- | --- | --- |
| `ENV` | `development` | `development`, `test`, `production` |
| `APP_NAME` / `LOG_LEVEL` | `ONVORA API` / `INFO` | |
| `DATABASE_URL` | `postgresql+psycopg://onvora@127.0.0.1:55432/onvora` | `postgres://` and `postgresql://` are normalised |
| `DB_POOL_SIZE` / `DB_MAX_OVERFLOW` | `5` / `5` | Keep modest on free Postgres |
| `SECRET_KEY` | dev placeholder | **Required in production**; signs JWTs, file links, OTP hashes and derives Fernet key |
| `ENCRYPTION_KEY` | unset | Optional separate Fernet key; set before storing encrypted PAN and keep stable |
| `ACCESS_TOKEN_TTL_MINUTES` / `REFRESH_TOKEN_TTL_DAYS` | `30` / `14` | |
| `COOKIE_SECURE` | `false` | Must be `true` on HTTPS deployments |
| `COOKIE_DOMAIN` | unset | Only set when sharing cookies across subdomains |
| `CSRF_PROTECT` | `true` | Keep enabled |
| `FILE_URL_TTL_SECONDS` / `MAX_UPLOAD_BYTES` | `300` / `10485760` | |
| `FRONTEND_URL` / `CORS_ORIGINS` | localhost origins | Exact HTTPS origins in production |
| `RATE_LIMIT_ENABLED` | `true` | Disable only in tests |
| `REDIS_URL` | empty | Optional Redis-compatible URL; enables shared atomic rate limits across replicas, with automatic in-memory fallback |
| `MAX_JSON_BODY_BYTES` | `1048576` | Maximum JSON request body size (multipart uploads use `MAX_UPLOAD_BYTES`) |
| `AI_PROVIDER` | `rules` | `rules`, `openai`, `openai_compatible` |
| `AI_API_KEY` / `AI_BASE_URL` / `AI_MODEL` | empty / OpenAI defaults | Required for LLM providers |
| `AI_TIMEOUT_SECONDS` / `AI_MAX_INPUT_CHARS` / `AI_MAX_OUTPUT_TOKENS` | `25` / `6000` / `1800` | |
| `EMAIL_BACKEND` | `noop` | `noop`, `smtp` or `resend` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD` | — | For `smtp` |
| `RESEND_API_KEY` | empty | For `resend` |
| `EMAIL_FROM` | `ONVORA <no-reply@onvora.app>` | Verified sender required by email providers |
| `OTP_TTL_MINUTES` / `OTP_MAX_ATTEMPTS` / `OTP_RESEND_SECONDS` | `10` / `5` / `30` | |
| `OTP_DEMO_MODE` | `false` | Demo only: returns OTP for `@demo.onvora.app`; never enable with real customers |
| `GOOGLE_CLIENT_ID` | empty | Enables Google Identity Services sign-in |
| `DEMO_SEED_PASSWORD` | `OnvoraDemo#2026` | Password used by `python -m app.seed` |

### Frontend (`frontend/.env.local` / host env)

| Variable | Default | Notes |
| --- | --- | --- |
| `BACKEND_URL` | `http://127.0.0.1:8000` | Server-side origin for `/api/*`, `/health*` rewrites. Baked at build time (Render/Vercel/Netlify) |
| `NEXT_PUBLIC_API_URL` | unset | Optional legacy fallback for `BACKEND_URL`; the proxy prefers `BACKEND_URL` |

---

## 6. Operations and troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| Login succeeds but next request returns 401 / CSRF_FAILED | `FRONTEND_URL`/`CORS_ORIGINS` do not match the browser origin, or `BACKEND_URL` points to the wrong API. Update env vars and redeploy; rebuild the web app if `BACKEND_URL` changed |
| Google button shows "not configured" | Set `GOOGLE_CLIENT_ID` on the API and add the web origin under Authorized JavaScript origins in Google Cloud Console |
| OTP request returns 503 `EMAIL_NOT_CONFIGURED` | Configure `EMAIL_BACKEND=resend` or `smtp` (or use a demo account on a deployment with `OTP_DEMO_MODE=true`) |
| OTP email not received | Check `EMAIL_FROM` domain verification, provider API key, Render logs; codes expire in 10 minutes; resend cooldown is 30 seconds |
| Cookies not sent on HTTPS | `COOKIE_SECURE=true` must be set and the app served over HTTPS. Cookies are set on the web origin via the proxy |
| First request to live site times out | Render free service cold start. Retry after ~30–60 s |
| `/health/ready` returns 503 | API cannot reach Postgres. Verify `DATABASE_URL`, TLS (`sslmode=require`) and database status |
| Render deploy fails at startup migration | Check `DATABASE_URL` privileges and logs; run `alembic upgrade head` from Render Shell to see details |
| Database disappeared after ~30 days | Render free Postgres expired. Create a new free database (or Neon), update `DATABASE_URL`, redeploy and re-run migrations/seed |
| `relation "..." does not exist` | Migrations were not applied. The container runs `alembic upgrade head` automatically |
| Large file upload fails | Default limit 10 MB (`MAX_UPLOAD_BYTES`); check platform request body limits as well |
| Next.js says `next start` is unsupported with standalone | That warning comes from `output: "standalone"`; Render still serves the build with `next start`. For self-hosting use `node .next/standalone/server.js` with static assets copied, or the Dockerfile |
| Need to change a Blueprint env var | Edit `render.yaml`, push, then Render Blueprint → **Manual sync → Approve** |

### Database backups and resets

- Render Postgres free plan includes limited retention; for demo data, re-run `python -m app.seed`.
- Disposable demo reset: `python -m app.seed --reset-demo` deletes demo records only (never run on real data).
- Schema rollback in an emergency: `alembic downgrade -1` (or `base`) — test on a copy first.

### CI/CD

- `.github/workflows/ci.yml` runs on pushes and pull requests to `main`: backend lint, migration
  reversibility (`upgrade → check → downgrade base → upgrade`), 43 tests against PostgreSQL 18,
  frontend lint/typecheck/build, and Docker image builds.
- Render serves both services from `main`; deploy updates with **Manual Deploy → Deploy latest commit**
  (or enable auto-deploy on each service).
- `.github/dependabot.yml` groups weekly minor/patch dependency updates and ignores major versions.
