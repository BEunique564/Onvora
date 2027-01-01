# Contributing to ONVORA

Thanks for helping improve ONVORA. This guide keeps changes predictable, reviewable and safe.

## Ground rules

- **Server is the source of truth.** Permissions, tenant scoping, totals, tax, deadlines and workflow state
  transitions are enforced in the FastAPI backend. Never rely on the UI for security or money math.
- **No fabricated data.** Ratings, verification badges, market prices and analytics must come from real records.
  Anything created by `app/seed.py` is labelled `[DEMO DATA]`.
- **Money is `Decimal`.** Use `Numeric(14, 2)` (or `(14, 3)` for quantities) and `app.core.money` helpers. Never use
  floats for invoice, quotation or payment amounts.
- **AI is assistive.** AI output is schema-validated, grounded in user input and always has a deterministic
  fallback. AI must never invent prices, award work, sign contracts or move money.

## Development setup

Prerequisites: Python 3.11+, Node.js 20.9+, PostgreSQL 16+ (18 recommended), and Docker if you want to run the
container stack.

```bash
# Backend
cd backend
python -m venv .venv
. .venv/Scripts/activate        # Windows: .venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
# Point DATABASE_URL at a PostgreSQL database, then:
alembic upgrade head
python -m app.seed
uvicorn app.main:app --reload --port 8000

# Frontend (new terminal)
cd frontend
npm ci
copy .env.example .env.local    # Windows: Copy-Item .env.example .env.local
npm run dev
```

Open <http://localhost:3000>. The Next.js server proxies `/api/*` to `BACKEND_URL` (default
`http://127.0.0.1:8000`), so cookies stay first-party in local development and production.

## Quality gates

Run these before opening a pull request. CI runs the same checks.

| Area | Command | What it checks |
| --- | --- | --- |
| Backend lint | `cd backend && ruff check app tests` | Lint, imports, security rules |
| Backend tests | `cd backend && pytest tests -q` | Unit, integration, tenant isolation, deadlines, AI validation, full E2E |
| Frontend lint | `cd frontend && npm run lint` | ESLint (Next.js + TypeScript rules) |
| Frontend types | `cd frontend && npm run typecheck` | TypeScript strict check |
| Frontend build | `cd frontend && npm run build` | Production build |

Backend tests need a disposable PostgreSQL database (`onvora_test`). `tests/conftest.py` resets tables between
tests. Override the connection string with `TEST_DATABASE_URL`.

## Migrations

- The schema is created by Alembic. Do not edit production tables by hand.
- After changing a model run `alembic revision --autogenerate -m "short description"` and review the generated
  migration (especially enums, constraints and circular foreign keys).
- Verify with `alembic upgrade head`, `alembic check`, `alembic downgrade -1`, `alembic upgrade head`.

## Branches and commits

- Branch from `main`: `feat/...`, `fix/...`, `docs/...`, `chore/...`.
- Use focused commits with imperative summaries, for example:
  `feat(orders): confirm milestone deliveries and complete purchase orders`.
- Keep documentation in sync with API, schema and workflow changes (`docs/API.md`, `docs/DATABASE.md`,
  `docs/SECURITY.md`).

## Pull requests

1. Describe the problem, the approach and any trade-offs.
2. Link related issues.
3. Include or update tests for behavioural changes.
4. Confirm the quality gates above pass.
5. Never commit secrets, real customer data or `.env` files. Use `.env.example` for new configuration keys.

By contributing you agree that your contributions are licensed under the MIT License.
