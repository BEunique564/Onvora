# ONVORA developer shortcuts.
# `make` is optional: every target mirrors a command documented in README.md.
# Activate the backend virtualenv (or set PYTHON=...) before running Python targets.

PYTHON ?= python

.PHONY: help install backend-install frontend-install migrate seed backend frontend test test-backend lint \
        typecheck build docker-up docker-down docker-logs docker-seed clean

help:
	@echo "ONVORA targets:"
	@echo "  install          Install backend and frontend dependencies"
	@echo "  migrate          Apply Alembic migrations to DATABASE_URL"
	@echo "  seed             Seed clearly-labelled demo data"
	@echo "  backend          Run FastAPI with autoreload on :8000"
	@echo "  frontend         Run Next.js dev server on :3000"
	@echo "  test             Run backend test suite"
	@echo "  lint             Ruff + ESLint"
	@echo "  typecheck        TypeScript type check"
	@echo "  build            Production build of the frontend"
	@echo "  docker-up        Build and start postgres + backend + frontend"
	@echo "  docker-down      Stop the compose stack"
	@echo "  docker-seed      Seed demo data in the backend container"

install: backend-install frontend-install

backend-install:
	cd backend && $(PYTHON) -m venv .venv && .venv/bin/python -m pip install -r requirements-dev.txt

frontend-install:
	cd frontend && npm ci

migrate:
	cd backend && $(PYTHON) -m alembic upgrade head

seed:
	cd backend && $(PYTHON) -m app.seed

backend:
	cd backend && $(PYTHON) -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

frontend:
	cd frontend && npm run dev

test: test-backend

test-backend:
	cd backend && $(PYTHON) -m pytest tests -q

lint:
	cd backend && $(PYTHON) -m ruff check app tests
	cd frontend && npm run lint

typecheck:
	cd frontend && npm run typecheck

build:
	cd frontend && npm run build

docker-up:
	docker compose up --build -d

docker-down:
	docker compose down

docker-logs:
	docker compose logs -f

docker-seed:
	docker compose exec backend python -m app.seed

clean:
	cd frontend && rm -rf .next out
	cd backend && rm -rf .pytest_cache .ruff_cache htmlcov .coverage
