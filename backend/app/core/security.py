"""Password hashing, tokens, field encryption and signed URL primitives."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import uuid
from datetime import timedelta
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from cryptography.fernet import Fernet, InvalidToken

from app.core.clock import utcnow
from app.core.config import get_settings

_hasher = PasswordHasher(time_cost=2, memory_cost=65536, parallelism=2)

ACCESS_TOKEN_TYPE = "access"


# --------------------------------------------------------------------------- passwords
def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    if not password_hash:
        return False
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def password_needs_rehash(password_hash: str) -> bool:
    try:
        return _hasher.check_needs_rehash(password_hash)
    except InvalidHashError:
        return True


# --------------------------------------------------------------------------- access JWT
def create_access_token(user_id: uuid.UUID, token_version: int = 0) -> tuple[str, int]:
    settings = get_settings()
    now = utcnow()
    expires_in = settings.access_token_ttl_minutes * 60
    payload = {
        "sub": str(user_id),
        "typ": ACCESS_TOKEN_TYPE,
        "ver": token_version,
        "jti": uuid.uuid4().hex,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=expires_in)).timestamp()),
        "iss": "onvora",
    }
    token = jwt.encode(payload, settings.secret_key, algorithm="HS256")
    return token, expires_in


def decode_access_token(token: str) -> dict[str, Any]:
    settings = get_settings()
    try:
        payload = jwt.decode(
            token,
            settings.secret_key,
            algorithms=["HS256"],
            issuer="onvora",
            options={"require": ["exp", "iat", "sub", "typ"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise ValueError("Token has expired") from exc
    except jwt.InvalidTokenError as exc:
        raise ValueError("Invalid token") from exc
    if payload.get("typ") != ACCESS_TOKEN_TYPE:
        raise ValueError("Invalid token type")
    return payload


# --------------------------------------------------------------------------- refresh tokens
def generate_refresh_token() -> tuple[str, str]:
    """Return (raw_token, sha256_hash). Raw tokens are only ever sent to the client."""
    raw = secrets.token_urlsafe(48)
    return raw, hash_token(raw)


def hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


# --------------------------------------------------------------------------- field encryption
def encrypt_sensitive(value: str | None) -> str | None:
    if not value:
        return None
    fernet = Fernet(get_settings().fernet_key)
    return fernet.encrypt(value.encode("utf-8")).decode("utf-8")


def decrypt_sensitive(value: str | None) -> str | None:
    if not value:
        return None
    try:
        fernet = Fernet(get_settings().fernet_key)
        return fernet.decrypt(value.encode("utf-8")).decode("utf-8")
    except InvalidToken:
        return None


def mask_secret(value: str | None, visible: int = 4) -> str | None:
    if not value:
        return None
    if len(value) <= visible:
        return "*" * len(value)
    return "*" * (len(value) - visible) + value[-visible:]


# --------------------------------------------------------------------------- signed file URLs
def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_file_token(document_id: uuid.UUID, nonce: int, ttl_seconds: int | None = None) -> tuple[str, int]:
    settings = get_settings()
    ttl = ttl_seconds or settings.file_url_ttl_seconds
    expires_at = int(utcnow().timestamp()) + ttl
    payload = _b64url(json.dumps({"d": str(document_id), "n": nonce, "e": expires_at}, separators=(",", ":")).encode())
    signature = hmac.new(settings.file_signing_key, payload.encode("ascii"), hashlib.sha256).digest()
    return f"{payload}.{_b64url(signature)}", expires_at


def verify_file_token(token: str) -> dict[str, Any]:
    """Verify a signed file token. Raises ValueError when invalid, tampered or expired."""
    settings = get_settings()
    try:
        payload_part, sig_part = token.split(".", 1)
        expected = hmac.new(settings.file_signing_key, payload_part.encode("ascii"), hashlib.sha256).digest()
        supplied = _b64url_decode(sig_part)
        if not hmac.compare_digest(expected, supplied):
            raise ValueError("Invalid signature")
        payload = json.loads(_b64url_decode(payload_part))
    except ValueError:
        raise
    except Exception as exc:  # malformed token
        raise ValueError("Malformed token") from exc
    if int(payload.get("e", 0)) < int(utcnow().timestamp()):
        raise ValueError("Link has expired")
    return payload


def constant_time_equals(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))
