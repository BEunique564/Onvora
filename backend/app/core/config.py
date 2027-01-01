"""Application settings, loaded from environment variables."""

from __future__ import annotations

import base64
import hashlib
from functools import lru_cache
from typing import Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_DEV_SECRET = "dev-only-insecure-secret-change-me-in-production-0001"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(".env", "../.env"), env_file_encoding="utf-8", extra="ignore")

    # --- Runtime -----------------------------------------------------------------
    env: Literal["development", "test", "production"] = "development"
    app_name: str = "ONVORA API"
    api_v1_prefix: str = "/api/v1"
    log_level: str = "INFO"

    # --- Database ----------------------------------------------------------------
    database_url: str = "postgresql+psycopg://onvora@127.0.0.1:55432/onvora"
    db_pool_size: int = 5
    db_max_overflow: int = 5
    db_echo: bool = False

    # --- Security ----------------------------------------------------------------
    secret_key: str = _DEV_SECRET
    encryption_key: str | None = None
    access_token_ttl_minutes: int = 30
    refresh_token_ttl_days: int = 14
    cookie_secure: bool = False
    cookie_domain: str | None = None
    csrf_protect: bool = True
    file_url_ttl_seconds: int = 300
    max_upload_bytes: int = 10 * 1024 * 1024  # 10 MB

    # --- Web ---------------------------------------------------------------------
    frontend_url: str = "http://localhost:3000"
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    # --- Rate limiting / scaling -------------------------------------------------
    rate_limit_enabled: bool = True
    # Optional Redis-compatible URL (Render Key Value, Upstash, ElastiCache...).
    # When set, sliding-window rate limits are enforced atomically in Redis so
    # every API replica shares the same counters. Falls back to in-process memory
    # automatically if Redis is missing or unreachable.
    redis_url: str | None = None
    # Guard against oversized JSON request bodies (multipart uploads use MAX_UPLOAD_BYTES).
    max_json_body_bytes: int = 1024 * 1024

    # --- AI provider (optional; deterministic fallback always available) ---------
    ai_provider: Literal["rules", "openai", "openai_compatible"] = "rules"
    ai_api_key: str | None = None
    ai_base_url: str = "https://api.openai.com/v1"
    ai_model: str = "gpt-4o-mini"
    ai_timeout_seconds: float = 25.0
    ai_max_input_chars: int = 6000
    ai_max_output_tokens: int = 1800

    # --- Email (optional) --------------------------------------------------------
    email_backend: Literal["noop", "smtp", "resend"] = "noop"
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: str | None = None
    resend_api_key: str | None = None
    email_from: str = "ONVORA <no-reply@onvora.app>"

    # --- Passwordless sign-in (email OTP + Google) ------------------------------
    otp_ttl_minutes: int = 10
    otp_max_attempts: int = 5
    otp_resend_seconds: int = 30
    # Demo mode returns the OTP in the API response only for @demo.onvora.app
    # accounts. Never enable this for a production database with real customers.
    otp_demo_mode: bool = False
    # Google Identity Services client ID. When set, the web app renders the
    # official "Continue with Google" button and the API verifies ID tokens.
    google_client_id: str | None = None

    # --- Demo / seed -------------------------------------------------------------
    demo_seed_password: str = "OnvoraDemo#2026"

    @field_validator("database_url")
    @classmethod
    def _normalize_database_url(cls, value: str) -> str:
        # Managed Postgres providers (Neon, Render, Supabase, Railway) hand out
        # postgres:// or postgresql:// URLs. Map them onto the psycopg3 driver.
        if value.startswith("postgres://"):
            return "postgresql+psycopg://" + value[len("postgres://") :]
        if value.startswith("postgresql://"):
            return "postgresql+psycopg://" + value[len("postgresql://") :]
        return value

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip().rstrip("/") for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def allowed_origins(self) -> list[str]:
        origins = {*self.cors_origin_list, self.frontend_url.rstrip("/")}
        return [o for o in origins if o]

    @property
    def is_production(self) -> bool:
        return self.env == "production"

    @property
    def fernet_key(self) -> bytes:
        """Derive a stable Fernet key from ENCRYPTION_KEY (or SECRET_KEY)."""
        raw = (self.encryption_key or self.secret_key).encode("utf-8")
        digest = hashlib.sha256(raw).digest()
        return base64.urlsafe_b64encode(digest)

    @property
    def file_signing_key(self) -> bytes:
        return hashlib.sha256(b"onvora:file-links:" + self.secret_key.encode("utf-8")).digest()

    @property
    def ai_enabled(self) -> bool:
        return self.ai_provider in {"openai", "openai_compatible"} and bool(self.ai_api_key)

    @property
    def email_delivery_enabled(self) -> bool:
        if self.email_backend == "smtp":
            return bool(self.smtp_host)
        if self.email_backend == "resend":
            return bool(self.resend_api_key)
        return False

    @property
    def google_enabled(self) -> bool:
        return bool(self.google_client_id)


@lru_cache
def get_settings() -> Settings:
    return Settings()


def reset_settings_cache() -> None:
    get_settings.cache_clear()
