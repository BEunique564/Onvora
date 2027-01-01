"""Shared FastAPI dependencies: database session, authentication, CSRF and rate limiting."""

from __future__ import annotations

import uuid
from typing import Annotated
from urllib.parse import urlparse

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import get_db
from app.core.errors import AuthError, ForbiddenError
from app.core.rate_limit import limiter
from app.core.security import decode_access_token
from app.models.core import User
from app.services.access import AuthContext

ACCESS_COOKIE = "onvora_access"
REFRESH_COOKIE = "onvora_refresh"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}

DbSession = Annotated[Session, Depends(get_db)]


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def enforce_rate_limit(
    request: Request,
    bucket: str,
    *,
    limit: int,
    window_seconds: int = 60,
    subject: str | None = None,
) -> None:
    if not get_settings().rate_limit_enabled:
        return
    limiter.check(f"{bucket}:{subject or client_ip(request)}", limit=limit, window_seconds=window_seconds)


def verify_csrf_origin(request: Request) -> None:
    """Cookie-authenticated mutations must originate from an allowed frontend origin."""
    settings = get_settings()
    if not settings.csrf_protect:
        return
    origin = request.headers.get("origin")
    if not origin:
        referer = request.headers.get("referer")
        if referer:
            parsed = urlparse(referer)
            origin = f"{parsed.scheme}://{parsed.netloc}"
    if not origin:
        raise ForbiddenError("Request origin could not be verified. Reload the app and try again.", code="CSRF_FAILED")
    if origin.rstrip("/") not in settings.allowed_origins:
        raise ForbiddenError("Request origin is not allowed for this action.", code="CSRF_FAILED")


def _extract_access_token(request: Request) -> tuple[str | None, bool]:
    header = request.headers.get("authorization")
    if header and header.lower().startswith("bearer "):
        return header[7:].strip() or None, False
    cookie = request.cookies.get(ACCESS_COOKIE)
    if cookie:
        return cookie, True
    return None, False


def _resolve_user(db: Session, token: str) -> User:
    try:
        payload = decode_access_token(token)
    except ValueError as exc:
        raise AuthError("Your session has expired. Please sign in again.", code="TOKEN_EXPIRED") from exc
    try:
        user_id = uuid.UUID(str(payload.get("sub")))
    except (ValueError, TypeError) as exc:
        raise AuthError("Invalid session token", code="INVALID_TOKEN") from exc
    user = db.get(User, user_id)
    if not user:
        raise AuthError("Your session is no longer valid. Please sign in again.", code="INVALID_TOKEN")
    if not user.is_active:
        raise AuthError("This account has been deactivated. Contact ONVORA support.", code="ACCOUNT_DISABLED")
    if int(payload.get("ver", -1)) != user.token_version:
        raise AuthError("Your session is no longer valid. Please sign in again.", code="TOKEN_REVOKED")
    return user


def get_auth(request: Request, db: DbSession) -> AuthContext:
    token, via_cookie = _extract_access_token(request)
    if not token:
        raise AuthError("Please sign in to continue", code="UNAUTHENTICATED")
    if via_cookie and request.method.upper() not in SAFE_METHODS:
        verify_csrf_origin(request)
    user = _resolve_user(db, token)
    return AuthContext.from_request(request, user, via_cookie)


def get_optional_auth(request: Request, db: DbSession) -> AuthContext | None:
    token, _via_cookie = _extract_access_token(request)
    if not token:
        return None
    try:
        user = _resolve_user(db, token)
    except AuthError:
        return None
    return AuthContext.from_request(request, user, False)


CurrentAuth = Annotated[AuthContext, Depends(get_auth)]
OptionalAuth = Annotated[AuthContext | None, Depends(get_optional_auth)]
