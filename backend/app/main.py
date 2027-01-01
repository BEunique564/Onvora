"""ONVORA API application factory and HTTP middleware."""

from __future__ import annotations

import logging
import time
import uuid
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from starlette.exceptions import HTTPException as StarletteHTTPException

from app import __version__
from app.api.routes import (
    admin,
    ai,
    auth,
    dashboard,
    files,
    meta,
    notifications,
    opportunities,
    orders,
    organisations,
    quotations,
    requests,
    vendors,
)
from app.core.clock import utcnow
from app.core.config import get_settings
from app.core.db import engine
from app.core.errors import AppError

logger = logging.getLogger("onvora.api")

API_DESCRIPTION = """
ONVORA is a B2B procurement marketplace for Indian businesses. Buyers publish requirements,
receive structured quotations, compare offers, negotiate, award, and manage purchase orders,
contracts, milestones, invoices, payments, reviews and disputes in one place. Vendors discover
opportunities, submit versioned quotations, negotiate and fulfil orders.

**Authentication**: JWT access tokens (30 minutes) are delivered both as an `HttpOnly` cookie
(`onvora_access`) and a Bearer token; opaque refresh tokens rotate in the `onvora_refresh` cookie.
Sign-in supports passwords, single-use email OTP codes and Google Identity Services ID tokens.
Every non-GET request authenticated by cookie must include an allowed `Origin` header (CSRF guard).

**Errors**: all failures use the envelope `{"error": {"code", "message", "details"}, "request_id": "..."}`.
"""

TAGS_METADATA = [
    {
        "name": "auth",
        "description": "Registration, password login, email OTP, Google sign-in, refresh-token rotation, profile and password.",
    },
    {"name": "organisations", "description": "Buyer organisation onboarding, team members and invitations."},
    {"name": "vendors", "description": "Vendor directory, onboarding, catalogue, verification and saved vendors."},
    {
        "name": "requests",
        "description": "Buyer procurement requests: drafts, publishing, attachments, matches, comparison and award.",
    },
    {
        "name": "opportunities",
        "description": "Vendor opportunity discovery, invitation responses and quotation submission.",
    },
    {"name": "quotations", "description": "Quotation revisions, attachments, negotiation threads and counter-offers."},
    {
        "name": "orders",
        "description": "Purchase orders, contracts, milestones, invoices, payments, reviews and disputes.",
    },
    {"name": "notifications", "description": "In-app notifications for the signed-in user."},
    {"name": "documents", "description": "Authorised document links and signed downloads."},
    {
        "name": "ai",
        "description": "AI-assisted requirement extraction, quotation analysis and negotiation drafting with deterministic fallback.",
    },
    {"name": "admin", "description": "Platform administration scoped by admin role."},
    {"name": "meta", "description": "Public categories, states, configuration and live landing statistics."},
    {"name": "dashboard", "description": "Role-specific dashboards and analytics."},
]


def _request_id(request: Request) -> str:
    return getattr(request.state, "request_id", "-")


def _error_response(
    request: Request,
    status_code: int,
    code: str,
    message: str,
    details: Any = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={
            "error": {"code": code, "message": message, "details": details if details is not None else {}},
            "request_id": _request_id(request),
        },
        headers=headers,
    )


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    logger.info("onvora.api.start env=%s version=%s", settings.env, __version__)
    yield
    engine.dispose()
    logger.info("onvora.api.stop")


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="ONVORA API",
        version=__version__,
        description=API_DESCRIPTION,
        openapi_url="/api/openapi.json",
        docs_url="/api/docs",
        redoc_url="/api/redoc",
        openapi_tags=TAGS_METADATA,
        contact={"name": "ONVORA", "url": "https://github.com/BEunique564/Onvora"},
        license_info={"name": "MIT"},
        lifespan=lifespan,
    )

    # ------------------------------------------------------------------ middleware
    @app.middleware("http")
    async def request_context(request: Request, call_next):
        incoming = request.headers.get("x-request-id", "").strip()
        rid = incoming[:64] if incoming and all(c.isalnum() or c in "-_." for c in incoming) else uuid.uuid4().hex
        request.state.request_id = rid
        started = time.perf_counter()
        is_api = request.url.path.startswith("/api")
        # Reject oversized bodies before they are buffered/parsed. Multipart uploads are
        # bounded by MAX_UPLOAD_BYTES plus a small multipart framing allowance.
        if request.method in {"POST", "PUT", "PATCH"}:
            content_type = request.headers.get("content-type", "").lower()
            raw_length = request.headers.get("content-length")
            if raw_length and raw_length.isdigit():
                body_size = int(raw_length)
                if "multipart/form-data" in content_type:
                    body_limit = settings.max_upload_bytes + 2 * 1024 * 1024
                else:
                    body_limit = settings.max_json_body_bytes
                if body_size > body_limit:
                    return _error_response(
                        request,
                        413,
                        "PAYLOAD_TOO_LARGE",
                        "Request body is too large.",
                        headers={"Connection": "close"},
                    )
        response = await call_next(request)
        response.headers["X-Request-ID"] = rid
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
        if settings.is_production:
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        if is_api:
            response.headers["Cache-Control"] = "no-store"
            response.headers["Pragma"] = "no-cache"
        elapsed_ms = (time.perf_counter() - started) * 1000
        if is_api and not request.url.path.endswith(("/health", "/health/ready")):
            logger.info(
                "http.request method=%s path=%s status=%s duration_ms=%.1f request_id=%s",
                request.method,
                request.url.path,
                response.status_code,
                elapsed_ms,
                rid,
            )
        return response

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key", "X-Request-ID", "X-Requested-With"],
        expose_headers=["X-Request-ID"],
        max_age=600,
    )

    # ------------------------------------------------------------------ exception handlers
    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError) -> JSONResponse:
        headers: dict[str, str] = {}
        if exc.status_code == 429:
            retry_after = exc.details.get("retry_after_seconds", 60) if isinstance(exc.details, dict) else 60
            headers["Retry-After"] = str(max(1, int(retry_after)))
        elif exc.status_code == 401:
            # Never let browsers cache an auth failure.
            headers["Cache-Control"] = "no-store"
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": exc.to_dict(), "request_id": _request_id(request)},
            headers=headers,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation(request: Request, exc: RequestValidationError) -> JSONResponse:
        fields = []
        for err in exc.errors():
            loc = [str(part) for part in err.get("loc", ()) if part not in ("body", "query", "path", "header")]
            fields.append(
                {
                    "field": ".".join(loc) or "request",
                    "message": str(err.get("msg", "Invalid value")),
                    "type": str(err.get("type", "value_error")),
                }
            )
        return _error_response(
            request,
            422,
            "VALIDATION_ERROR",
            "Some fields need attention. Please review the highlighted inputs.",
            {"fields": fields},
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        code_map = {
            400: "BAD_REQUEST",
            401: "UNAUTHENTICATED",
            403: "FORBIDDEN",
            404: "NOT_FOUND",
            405: "METHOD_NOT_ALLOWED",
            409: "CONFLICT",
            413: "PAYLOAD_TOO_LARGE",
            415: "UNSUPPORTED_MEDIA_TYPE",
            422: "VALIDATION_ERROR",
            429: "RATE_LIMITED",
        }
        message = str(exc.detail) if exc.detail else "Request failed"
        if exc.status_code == 404 and message == "Not Found":
            message = "The requested resource was not found"
        headers = dict(getattr(exc, "headers", None) or {})
        return _error_response(
            request, exc.status_code, code_map.get(exc.status_code, "HTTP_ERROR"), message, headers=headers
        )

    @app.exception_handler(Exception)
    async def handle_unexpected(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("http.unhandled request_id=%s path=%s", _request_id(request), request.url.path)
        return _error_response(
            request,
            500,
            "INTERNAL_ERROR",
            "Something went wrong on our side. Please try again in a moment.",
        )

    # ------------------------------------------------------------------ routes
    @app.get("/", include_in_schema=False)
    def root() -> dict[str, Any]:
        return {
            "name": "ONVORA API",
            "tagline": "Connect. Procure. Grow.",
            "version": __version__,
            "docs": "/api/docs",
            "openapi": "/api/openapi.json",
            "health": "/health",
        }

    @app.get("/health", tags=["meta"])
    def health() -> dict[str, Any]:
        return {"status": "ok", "service": "onvora-api", "version": __version__, "time": utcnow().isoformat()}

    @app.get("/health/ready", tags=["meta"])
    def health_ready() -> JSONResponse:
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
        except Exception:  # noqa: BLE001
            logger.exception("health.ready.database_unreachable")
            return JSONResponse(
                status_code=503,
                content={"status": "not_ready", "database": "unreachable", "version": __version__},
            )
        return JSONResponse(status_code=200, content={"status": "ready", "database": "ok", "version": __version__})

    for router in (
        auth.router,
        organisations.router,
        vendors.router,
        requests.router,
        opportunities.router,
        quotations.router,
        orders.router,
        notifications.router,
        files.router,
        ai.router,
        admin.router,
        meta.router,
        dashboard.router,
    ):
        app.include_router(router, prefix="/api/v1")

    return app


app = create_app()
