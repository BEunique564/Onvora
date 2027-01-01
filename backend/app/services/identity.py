"""Passwordless identity flows: email OTP challenges and Google ID-token sign-in."""

from __future__ import annotations

import hashlib
import hmac
import logging
import secrets
from datetime import timedelta
from typing import Any

import httpx
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.clock import utcnow
from app.core.config import get_settings
from app.core.errors import (
    AuthError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
    RateLimitedError,
    ServiceUnavailableError,
)
from app.core.security import hash_password
from app.models.core import AuthOtpChallenge, OAuthAccount, User
from app.models.enums import AccountType
from app.schemas.core import GoogleAuthIn, OtpRequestIn, OtpVerifyIn
from app.services.accounts import IssuedSession, issue_session
from app.services.audit import log_audit
from app.services.notifications import send_email

logger = logging.getLogger("onvora.identity")

GOOGLE_TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"
GOOGLE_ISSUERS = {"accounts.google.com", "https://accounts.google.com"}
DEMO_EMAIL_SUFFIX = "@demo.onvora.app"


def _otp_hash(email: str, code: str) -> str:
    settings = get_settings()
    material = f"{settings.secret_key}:email-otp:{email}:{code}".encode()
    return hashlib.sha256(material).hexdigest()


def _unusable_password_hash() -> str:
    """Random, never-disclosed password hash for OTP/Google-only accounts."""
    return hash_password(secrets.token_urlsafe(48))


def request_otp(db: Session, data: OtpRequestIn, *, ip_address: str | None) -> dict[str, Any]:
    settings = get_settings()
    now = utcnow()
    email = str(data.email)

    user = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
    if data.purpose == "login":
        if not user:
            raise NotFoundError(
                "No ONVORA account uses this email. Create an account or register first.",
                code="ACCOUNT_NOT_FOUND",
            )
        if not user.is_active:
            raise ForbiddenError("This account has been deactivated. Contact ONVORA support.", code="ACCOUNT_DISABLED")
    elif user:
        raise ConflictError(
            "An account with this email already exists. Sign in with an OTP instead.", code="EMAIL_TAKEN"
        )

    latest = db.execute(
        select(AuthOtpChallenge)
        .where(AuthOtpChallenge.email == email)
        .order_by(AuthOtpChallenge.created_at.desc())
        .limit(1)
    ).scalar_one_or_none()
    if latest and latest.created_at and latest.created_at > now - timedelta(seconds=settings.otp_resend_seconds):
        wait = max(int((latest.created_at + timedelta(seconds=settings.otp_resend_seconds) - now).total_seconds()), 1)
        raise RateLimitedError(
            f"Please wait {wait} seconds before requesting another code.",
            code="OTP_RESEND_COOLDOWN",
            details={"retry_after_seconds": wait},
        )

    demo_eligible = settings.otp_demo_mode and email.endswith(DEMO_EMAIL_SUFFIX)
    console_mode = (not settings.is_production) and not settings.email_delivery_enabled
    if not (demo_eligible or console_mode) and not settings.email_delivery_enabled:
        raise ServiceUnavailableError(
            "Email OTP delivery is not configured on this server yet. Use Google or password sign-in instead.",
            code="EMAIL_NOT_CONFIGURED",
        )

    # Only the newest challenge for an email can be used.
    db.execute(
        update(AuthOtpChallenge)
        .where(AuthOtpChallenge.email == email, AuthOtpChallenge.consumed_at.is_(None))
        .values(consumed_at=now)
    )
    code = f"{secrets.randbelow(1_000_000):06d}"
    purpose = data.purpose
    challenge = AuthOtpChallenge(
        email=email,
        purpose=purpose,
        code_hash=_otp_hash(email, code),
        expires_at=now + timedelta(minutes=settings.otp_ttl_minutes),
        max_attempts=settings.otp_max_attempts,
        account_type=data.account_type if purpose == "signup" else None,
        full_name=data.full_name if purpose == "signup" else None,
        phone=data.phone if purpose == "signup" else None,
        ip_address=ip_address,
    )
    db.add(challenge)
    db.flush()
    log_audit(
        db,
        action="auth.otp_requested",
        entity_type="user",
        entity_id=user.id if user else None,
        actor_user_id=user.id if user else None,
        actor_role=user.account_type.value if user else "anonymous",
        meta={"purpose": purpose, "email": email},
        ip_address=ip_address,
    )
    db.commit()

    if demo_eligible:
        delivery = "demo"
    elif console_mode:
        delivery = "console"
    else:
        delivery = "email"
        sent = send_email(
            email,
            f"{code} is your ONVORA verification code",
            f"Your ONVORA verification code is {code}.\n\n"
            f"It expires in {settings.otp_ttl_minutes} minutes and can be used once. "
            "If you did not request this code, you can ignore this email.\n",
        )
        if not sent:
            raise ServiceUnavailableError(
                "We could not send the verification email right now. Please try again in a moment.",
                code="EMAIL_DELIVERY_FAILED",
            )

    demo_code = code if delivery in {"demo", "console"} else None
    if console_mode:
        logger.info("otp.console email=%s purpose=%s code=%s", email, purpose, code)
    response: dict[str, Any] = {
        "sent": True,
        "channel": "email",
        "delivery": delivery,
        "expires_in": settings.otp_ttl_minutes * 60,
        "resend_in": settings.otp_resend_seconds,
    }
    if demo_code:
        response["demo_code"] = demo_code
    return response


def verify_otp(
    db: Session, data: OtpVerifyIn, *, ip_address: str | None, user_agent: str | None
) -> IssuedSession:
    now = utcnow()
    email = str(data.email)
    challenge = db.execute(
        select(AuthOtpChallenge)
        .where(AuthOtpChallenge.email == email, AuthOtpChallenge.consumed_at.is_(None))
        .order_by(AuthOtpChallenge.created_at.desc())
        .limit(1)
        .with_for_update()
    ).scalar_one_or_none()
    if not challenge:
        raise AuthError("Request a new verification code to continue.", code="OTP_NOT_FOUND")
    if challenge.expires_at <= now:
        challenge.consumed_at = now
        db.commit()
        raise AuthError("This verification code has expired. Request a new one.", code="OTP_EXPIRED")
    if challenge.attempts >= challenge.max_attempts:
        challenge.consumed_at = now
        db.commit()
        raise RateLimitedError(
            "Too many incorrect attempts. Request a new verification code.", code="OTP_ATTEMPTS_EXCEEDED"
        )
    expected = _otp_hash(email, data.code)
    if not hmac.compare_digest(expected, challenge.code_hash):
        challenge.attempts += 1
        exhausted = challenge.attempts >= challenge.max_attempts
        if exhausted:
            challenge.consumed_at = now
        db.commit()
        if exhausted:
            raise RateLimitedError(
                "Too many incorrect attempts. Request a new verification code.", code="OTP_ATTEMPTS_EXCEEDED"
            )
        raise AuthError("That code is not correct. Check the 6-digit code and try again.", code="OTP_INVALID")

    challenge.consumed_at = now
    user = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
    if challenge.purpose == "login":
        if not user:
            db.commit()
            raise AuthError("This account is no longer available.", code="OTP_INVALID")
        if not user.is_active:
            db.commit()
            raise ForbiddenError("This account has been deactivated. Contact ONVORA support.", code="ACCOUNT_DISABLED")
        user.email_verified = True
        user.email = user.email.lower()
        user.last_login_at = now
        user.failed_login_attempts = 0
        user.locked_until = None
        action = "auth.otp_login"
        meta = {"method": "email_otp"}
        created = False
    else:
        if user:
            db.commit()
            raise ConflictError("An account with this email already exists. Sign in with an OTP instead.", code="EMAIL_TAKEN")
        if not challenge.account_type or challenge.account_type not in {"buyer", "vendor"} or not challenge.full_name:
            db.commit()
            raise AuthError("This sign-up code is incomplete. Request a new code.", code="OTP_INVALID")
        user = User(
            email=email,
            password_hash=_unusable_password_hash(),
            full_name=challenge.full_name,
            phone=challenge.phone,
            account_type=AccountType(challenge.account_type),
            is_active=True,
            email_verified=True,
            last_login_at=now,
        )
        db.add(user)
        db.flush()
        action = "auth.otp_signup"
        meta = {"method": "email_otp", "account_type": user.account_type.value}
        created = True

    log_audit(
        db,
        action=action,
        entity_type="user",
        entity_id=user.id,
        actor_user_id=user.id,
        actor_role=user.account_type.value,
        meta={**meta, "new_account": created},
        ip_address=ip_address,
        user_agent=user_agent,
    )
    session = issue_session(db, user, ip_address=ip_address, user_agent=user_agent)
    db.commit()
    return session


def verify_google_credential(credential: str) -> dict[str, Any]:
    """Validate a Google Identity Services ID token against Google's tokeninfo endpoint."""
    settings = get_settings()
    try:
        response = httpx.get(GOOGLE_TOKENINFO_URL, params={"id_token": credential}, timeout=10.0)
    except httpx.HTTPError as exc:
        raise AuthError("Google sign-in could not be reached. Please try again.", code="GOOGLE_UNAVAILABLE") from exc
    if response.status_code != 200:
        raise AuthError("Google sign-in could not be verified. Please try again.", code="GOOGLE_TOKEN_INVALID")
    try:
        claims = response.json()
    except ValueError as exc:
        raise AuthError("Google sign-in response was invalid.", code="GOOGLE_TOKEN_INVALID") from exc
    if not isinstance(claims, dict):
        raise AuthError("Google sign-in response was invalid.", code="GOOGLE_TOKEN_INVALID")
    if claims.get("aud") != settings.google_client_id:
        raise AuthError("Google sign-in was issued for a different application.", code="GOOGLE_TOKEN_INVALID")
    if claims.get("iss") not in GOOGLE_ISSUERS:
        raise AuthError("Google sign-in issuer is not recognised.", code="GOOGLE_TOKEN_INVALID")
    if str(claims.get("email_verified", "")).lower() != "true":
        raise AuthError("Your Google email address is not verified.", code="GOOGLE_EMAIL_UNVERIFIED")
    email = str(claims.get("email") or "").strip().lower()
    sub = str(claims.get("sub") or "").strip()
    if not email or not sub:
        raise AuthError("Google sign-in did not include an email address.", code="GOOGLE_TOKEN_INVALID")
    try:
        exp = int(claims.get("exp", 0))
    except (TypeError, ValueError):
        exp = 0
    if exp and exp <= int(utcnow().timestamp()):
        raise AuthError("Google sign-in has expired. Please try again.", code="GOOGLE_TOKEN_INVALID")
    return claims


def google_login(
    db: Session, data: GoogleAuthIn, *, ip_address: str | None, user_agent: str | None
) -> IssuedSession:
    settings = get_settings()
    if not settings.google_enabled:
        raise ServiceUnavailableError(
            "Google sign-in is not configured on this server yet. Use email OTP or password sign-in.",
            code="GOOGLE_NOT_CONFIGURED",
        )
    claims = verify_google_credential(data.credential)
    email = str(claims["email"]).strip().lower()
    sub = str(claims["sub"]).strip()
    now = utcnow()

    link = db.execute(
        select(OAuthAccount).where(OAuthAccount.provider == "google", OAuthAccount.provider_account_id == sub)
    ).scalar_one_or_none()
    created = False
    if link:
        user = db.get(User, link.user_id)
        if not user:
            raise AuthError("This Google sign-in is no longer linked. Please sign in another way.", code="GOOGLE_TOKEN_INVALID")
    else:
        user = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
        if not user:
            raw_name = str(claims.get("name") or "").strip()
            full_name = " ".join(raw_name.split())[:120] or email.split("@")[0].replace(".", " ").title()[:120]
            if len(full_name) < 2:
                full_name = "ONVORA Member"
            user = User(
                email=email,
                password_hash=_unusable_password_hash(),
                full_name=full_name,
                phone=None,
                account_type=AccountType(data.account_type),
                is_active=True,
                email_verified=True,
            )
            db.add(user)
            db.flush()
            created = True
        db.add(OAuthAccount(user_id=user.id, provider="google", provider_account_id=sub, email=email))

    if not user.is_active:
        raise ForbiddenError("This account has been deactivated. Contact ONVORA support.", code="ACCOUNT_DISABLED")
    user.email_verified = True
    user.last_login_at = now
    user.failed_login_attempts = 0
    user.locked_until = None
    log_audit(
        db,
        action="auth.google_signup" if created else "auth.google_login",
        entity_type="user",
        entity_id=user.id,
        actor_user_id=user.id,
        actor_role=user.account_type.value,
        meta={"method": "google", "new_account": created, "email": email},
        ip_address=ip_address,
        user_agent=user_agent,
    )
    session = issue_session(db, user, ip_address=ip_address, user_agent=user_agent)
    db.commit()
    return session
