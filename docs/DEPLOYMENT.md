# Deployment Guide

ONVORA deploys as three independent pieces:

| Tier | What | Recommended free host | Repo location |
| --- | --- | --- | --- |
| Web | Next.js 16 app (SSR + `/api/*` proxy) | **Netlify** (automatic Next.js runtime) or Vercel | `frontend/` |
| API | FastAPI + uvicorn in Docker | **Render** (Docker web service) | `backend/` |
| DB | PostgreSQL 16+ | **Render Postgres** free instance or Neon | managed service |

The browser only ever talks to the web origin. The Next.js server proxies `/api/*` to `BACKEND_URL`,
which keeps authentication cookies first-party and avoids cross-site cookie blocking.

```
Browser ──HTTPS──► Netlify/Vercel (Next.js) ──HTTPS──► Render (FastAPI Docker) ──TLS──► Render Postgres / Neon
```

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

For a throwaway local cluster on port 55432 (matches the defaults):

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

### Frontend

```powershell
cd frontend
npm ci
Copy-Item .env.example .env.local
npm run dev
```

Open <http://localhost:3000>. Sign in with the demo accounts or use the one-click demo buttons on
`/login` (visible because `ENV=development`).

---

## 2. Docker Compose (single command)

```bash
docker compose up --build -d
docker compose exec backend python -m app.seed   # optional demo data
```

- Web: <http://localhost:3000>
- API: <http://localhost:8000> (docs at `/api/docs`)
- Postgres: internal `db:5432`, persisted in the `onvora_pgdata` volume
- Backend container applies `alembic upgrade head` before starting uvicorn
- The frontend image is built with `BACKEND_URL=http://backend:8000`; rebuild it if the API URL changes

Stop with `docker compose down` (add `-v` to wipe the database volume).

---

## 3. Production on Render (API + Postgres) and Netlify (web)

This is the primary documented free-tier topology. Both platforms deploy automatically from GitHub
`main`.

### 3.1 Push the repository

```bash
git push origin main
```

### 3.2 PostgreSQL

**Option A — Render Postgres (free):**

1. Render Dashboard → **New → Postgres** → name `onvora-db`, region Oregon (or closest), PostgreSQL 16+
   (18 available), Free plan.
2. Once status is **Available**, copy the **External Database URL** (or Internal if the API also runs
   on Render).
3. Note: Render free Postgres instances expire after ~30 days unless upgraded. For a longer-lived free
   database use Neon.

**Option B — Neon (free):**

1. Create a project at <https://console.neon.tech> and copy the pooled or direct connection string
   (`postgresql://user:password@host/dbname?sslmode=require`).
2. The backend normalises `postgres://`/`postgresql://` to `postgresql+psycopg://` automatically.

### 3.3 API on Render (Blueprint)

1. Render Dashboard → **New → Blueprint** → connect `BEunique564/Onvora` on branch `main`.
2. Render reads `render.yaml` and proposes the Docker web service `onvora-api`.
3. Fill the variables marked `sync: false`:

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | Render Postgres URL or Neon URL (include `?sslmode=require` if not already present) |
   | `FRONTEND_URL` | Public web URL, e.g. `https://onvora.netlify.app` |
   | `CORS_ORIGINS` | Same as `FRONTEND_URL` (comma-separated if multiple) |

4. Apply. Render generates `SECRET_KEY`, builds `backend/Dockerfile`, and starts the container. The
   start command applies migrations (`alembic upgrade head`) then runs uvicorn on `$PORT`.
5. Wait for the health check `/health/ready` to pass; note the API URL, e.g.
   `https://onvora-api.onrender.com`.
6. Optional demo seed: Render service → **Shell** → `python -m app.seed`.

Resulting environment for the API:

| Key | Example / notes |
| --- | --- |
| `ENV` | `production` |
| `PORT` | injected by Render |
| `DATABASE_URL` | `postgresql://user:pass@host/db?sslmode=require` |
| `SECRET_KEY` | generated (`sync: false` if manual service) |
| `FRONTEND_URL` | `https://<web-domain>` |
| `CORS_ORIGINS` | `https://<web-domain>` |
| `COOKIE_SECURE` | `true` |
| `CSRF_PROTECT` | `true` |
| `RATE_LIMIT_ENABLED` | `true` |
| `AI_PROVIDER` | `rules` (or `openai` + `AI_API_KEY` + `AI_MODEL`) |
| `EMAIL_BACKEND` | `noop` (or `smtp` + SMTP settings) |
| `ACCESS_TOKEN_TTL_MINUTES` | `30` |
| `REFRESH_TOKEN_TTL_DAYS` | `14` |
| `FILE_URL_TTL_SECONDS` | `300` |
| `MAX_UPLOAD_BYTES` | `10485760` |

### 3.4 Web on Netlify

1. Netlify Dashboard → **Add new site → Import an existing project** → GitHub → `BEunique564/Onvora`.
2. Build settings are read from `netlify.toml` at the repo root:

   | Setting | Value |
   | --- | --- |
   | Base directory | `frontend` |
   | Build command | `npm run build` |
   | Publish directory | `.next` |
   | Node version | `22` (via `NODE_VERSION`, or `NODE_VERSION=22` env if the UI needs it) |

3. Add environment variable **`BACKEND_URL`** = `https://onvora-api.onrender.com` (no trailing slash).
   The Next.js rewrites are evaluated during build, so set it **before** the first deploy and trigger a
   redeploy if it changes.
4. Deploy. Netlify provisions the Next.js runtime automatically.
5. Update the Render API service's `FRONTEND_URL` and `CORS_ORIGINS` to the final Netlify URL
   (`https://<site>.netlify.app`) and let it redeploy (or edit env vars to trigger a restart).

> Netlify site URL may be something like `https://onvora-procurement.netlify.app`. Custom domains can
> be added under Domain management.

### 3.5 Verify the deployment

1. `GET https://<api>/health/ready` → `{"status":"ready","database":"ok"}`.
2. `GET https://<web>/` loads the landing page; `GET https://<web>/vendors` lists verified/public vendors.
3. Open browser DevTools → Network → sign in at `/login` with a demo account; verify `onvora_access`
   and `onvora_refresh` cookies are set on the **web** origin with `HttpOnly`, `Secure`, `SameSite=Lax`.
4. Walk through a buyer publish → vendor quote → buyer compare/negotiate/award → contract sign → PO
   acknowledge → milestone → invoice → payment → review flow.
5. Admin login → `/admin` → check Audit integrity card shows valid chain.

> Render free web services spin down after inactivity; the first request may take ~30–60 seconds.
> The Next.js proxy waits for the API response, so simply retry once if the first page load times out.

---

## 4. Alternative: Vercel for the web tier

Vercel is a first-class host for Next.js. The repository root is a monorepo, so set the project root
to `frontend`:

```bash
npm i -g vercel
vercel login
cd frontend
vercel link          # create project, root directory = frontend
vercel env add BACKEND_URL production   # value: https://<render-api-url>
vercel --prod
```

Or in the Vercel dashboard: **Add New → Project → import repository → Root Directory = `frontend`**;
framework preset Next.js; add `BACKEND_URL`; deploy. Add the resulting Vercel production domain to the
API's `FRONTEND_URL` and `CORS_ORIGINS` (and redeploy/restart the API). If you use Neon, you can create
it through the Vercel Marketplace and reference the same `DATABASE_URL` in Render.

---

## 5. Environment variables reference

### Backend (`backend/.env` / host env)

| Variable | Default | Notes |
| --- | --- | --- |
| `ENV` | `development` | `development`, `test`, `production` |
| `APP_NAME` / `LOG_LEVEL` | `ONVORA API` / `INFO` | |
| `DATABASE_URL` | `postgresql+psycopg://onvora@127.0.0.1:55432/onvora` | `postgres://` and `postgresql://` URLs are normalised |
| `DB_POOL_SIZE` / `DB_MAX_OVERFLOW` | `5` / `5` | Keep modest on free Postgres |
| `SECRET_KEY` | dev placeholder | **Required in production**; signs JWTs, file links, derives Fernet key |
| `ENCRYPTION_KEY` | unset | Optional separate Fernet key; set before storing encrypted PAN and keep stable |
| `ACCESS_TOKEN_TTL_MINUTES` | `30` | |
| `REFRESH_TOKEN_TTL_DAYS` | `14` | |
| `COOKIE_SECURE` | `false` | Must be `true` on HTTPS deployments |
| `COOKIE_DOMAIN` | unset | Only set when sharing cookies across subdomains |
| `CSRF_PROTECT` | `true` | Keep enabled |
| `FILE_URL_TTL_SECONDS` | `300` | Signed download link lifetime |
| `MAX_UPLOAD_BYTES` | `10485760` | 10 MB |
| `FRONTEND_URL` | `http://localhost:3000` | Used in CSRF allowlist and links |
| `CORS_ORIGINS` | localhost origins | Comma-separated |
| `RATE_LIMIT_ENABLED` | `true` | Disable only in tests |
| `AI_PROVIDER` | `rules` | `rules`, `openai`, `openai_compatible` |
| `AI_API_KEY` | empty | Required for LLM providers |
| `AI_BASE_URL` / `AI_MODEL` | OpenAI defaults | Override for compatible endpoints |
| `AI_TIMEOUT_SECONDS` / `AI_MAX_INPUT_CHARS` / `AI_MAX_OUTPUT_TOKENS` | `25` / `6000` / `1800` | |
| `EMAIL_BACKEND` | `noop` | `noop` or `smtp` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `EMAIL_FROM` | — | Needed when `EMAIL_BACKEND=smtp` |
| `DEMO_SEED_PASSWORD` | `OnvoraDemo#2026` | Password used by `python -m app.seed` |

### Frontend (`frontend/.env.local` / Netlify or Vercel env)

| Variable | Default | Notes |
| --- | --- | --- |
| `BACKEND_URL` | `http://127.0.0.1:8000` | Server-side origin for `/api/*`, `/health*` rewrites. Set before building |
| `NEXT_PUBLIC_API_URL` | unset | Optional legacy fallback for `BACKEND_URL`; the proxy prefers `BACKEND_URL` |

---

## 6. Operations and troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| Login succeeds but next request returns 401 / CSRF_FAILED | `FRONTEND_URL`/`CORS_ORIGINS` do not match the browser origin, or `BACKEND_URL` points to the wrong API. Update env vars and redeploy the API; rebuild the web app if `BACKEND_URL` changed |
| Cookies not sent on HTTPS | `COOKIE_SECURE=true` must be set, and the app must be served over HTTPS. Cookies are set on the web origin via the proxy |
| First request to live site times out | Render free service cold start. Retry after ~30–60 s |
| `/health/ready` returns 503 | API cannot reach Postgres. Verify `DATABASE_URL`, TLS (`sslmode=require`) and database status |
| Render deploy fails at startup migration | Check `DATABASE_URL` privileges and logs; run `alembic upgrade head` from Render Shell to see details |
| Database disappeared after ~30 days | Render free Postgres expired. Create a new free database (or Neon) and re-run migrations/seed |
| `relation "..." does not exist` | Migrations were not applied. The container runs `alembic upgrade head` automatically; for manual services use Docker or add it to the start command |
| Large file upload fails | Default limit 10 MB (`MAX_UPLOAD_BYTES`); check platform request body limits as well |
| Netlify build cannot find Backend | Build only needs `BACKEND_URL` as a value; the API does not have to be reachable during build |

### Database backups and resets

- Render Postgres free plan includes limited retention; for demo data, re-run `python -m app.seed`.
- Disposable demo reset: `python -m app.seed --reset-demo` deletes demo records only (never run on
  real data).
- Schema rollback in an emergency: `alembic downgrade -1` (or `base`) — test on a copy first.

### CI/CD

- `.github/workflows/ci.yml` runs on pushes and pull requests to `main`: backend lint, migration
  reversibility, 32 tests against PostgreSQL 18, frontend lint/typecheck/build, and Docker image builds.
- Netlify and Render deploy automatically on push to `main` once connected.
- `.github/dependabot.yml` groups weekly dependency updates for pip, npm, GitHub Actions and Docker.
