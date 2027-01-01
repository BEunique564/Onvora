"""Pytest configuration: isolated test database, clean state per test, API clients."""

from __future__ import annotations

import os
from collections.abc import Iterator

# Configure the app for tests BEFORE importing application modules.
# TEST_DATABASE_URL lets CI (or a local Postgres on another port) point tests at a
# disposable database; the default matches the documented local development setup.
os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://onvora@127.0.0.1:55432/onvora_test"
)
os.environ["ENV"] = "test"
os.environ["RATE_LIMIT_ENABLED"] = "false"
os.environ["CSRF_PROTECT"] = "true"
os.environ["SECRET_KEY"] = "test-secret-key-for-onvora-tests-only-0123456789abcdef"
os.environ["AI_PROVIDER"] = "rules"
os.environ["FRONTEND_URL"] = "http://localhost:3000"
os.environ["CORS_ORIGINS"] = "http://localhost:3000,http://127.0.0.1:3000"
os.environ["COOKIE_SECURE"] = "false"

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

import app.models  # noqa: F401  (register every table)
from app.core.db import SessionLocal, engine
from app.main import app
from app.models.base import Base
from app.seed import seed_categories

ALLOWED_ORIGIN = "http://localhost:3000"


@pytest.fixture(scope="session", autouse=True)
def _schema() -> Iterator[None]:
    Base.metadata.create_all(bind=engine)
    yield


@pytest.fixture(autouse=True)
def clean_db(_schema: None) -> Iterator[None]:
    table_names = [t.name for t in Base.metadata.sorted_tables]
    with engine.begin() as conn:
        conn.execute(text(f"TRUNCATE TABLE {', '.join(table_names)} RESTART IDENTITY CASCADE"))
    yield


@pytest.fixture
def categories() -> dict[str, str]:
    with SessionLocal() as db:
        cats = seed_categories(db)
        return {slug: str(cat.id) for slug, cat in cats.items()}


@pytest.fixture
def make_client():
    clients: list[TestClient] = []

    def _make(*, origin: str | None = ALLOWED_ORIGIN, bearer: str | None = None) -> TestClient:
        headers: dict[str, str] = {}
        if origin is not None:
            headers["Origin"] = origin
        if bearer:
            headers["Authorization"] = f"Bearer {bearer}"
        client = TestClient(app, headers=headers)
        clients.append(client)
        return client

    yield _make
    for client in clients:
        client.close()
