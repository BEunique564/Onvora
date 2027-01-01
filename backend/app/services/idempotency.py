"""Idempotency-Key support for retry-safe create actions."""

from __future__ import annotations

import hashlib
import json
from collections.abc import Callable
from datetime import timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import utcnow
from app.core.errors import ConflictError, ValidationError
from app.models.comms import IdempotencyKey
from app.services.access import AuthContext

IDEMPOTENCY_TTL_HOURS = 24


def _canonical_hash(payload: Any) -> str:
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _json_safe(payload: Any) -> Any:
    return json.loads(json.dumps(payload, default=str))


def run_idempotent(
    db: Session,
    auth: AuthContext,
    *,
    scope: str,
    key: str | None,
    payload: Any,
    fn: Callable[[], dict[str, Any]],
    status_code: int = 201,
) -> tuple[dict[str, Any], int, bool]:
    """Execute ``fn`` at most once for a given (user, scope, Idempotency-Key).

    ``fn`` may mutate the session and must flush but not commit. When no key is
    supplied the function runs normally and this helper commits on success so
    business state and the idempotency record are atomic.
    Returns ``(response_body, status_code, replayed)``.
    """
    if key is not None and (len(key) < 8 or len(key) > 160):
        raise ValidationError("Idempotency-Key header must be between 8 and 160 characters")

    request_hash = _canonical_hash(payload)
    if key:
        existing = db.execute(
            select(IdempotencyKey).where(
                IdempotencyKey.user_id == auth.user.id,
                IdempotencyKey.scope == scope,
                IdempotencyKey.key == key,
            )
        ).scalar_one_or_none()
        if existing:
            if existing.expires_at > utcnow():
                if existing.request_hash != request_hash:
                    raise ConflictError(
                        "This Idempotency-Key was already used with a different request payload",
                        code="IDEMPOTENCY_KEY_REUSED",
                    )
                return existing.response_body, existing.status_code, True
            db.delete(existing)
            db.flush()

    result = _json_safe(fn())
    if key:
        db.add(
            IdempotencyKey(
                user_id=auth.user.id,
                scope=scope,
                key=key,
                request_hash=request_hash,
                status_code=status_code,
                response_body=result,
                resource_id=str(result.get("id") or result.get("po_number") or result.get("request_id") or "")[:64],
                expires_at=utcnow() + timedelta(hours=IDEMPOTENCY_TTL_HOURS),
            )
        )
    db.commit()
    return result, status_code, False
