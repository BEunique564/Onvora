"""Authentication and account routes."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request, Response
from sqlalchemy.orm import Session

from app.api.deps import ACCESS_COOKIE, REFRESH_COOKIE, CurrentAuth, DbSession, client_ip, enforce_rate_limit
from app.core.config import get_settings
from app.core.errors import AuthError
from app.models.core import User
from app.schemas.core import (
    ChangePasswordIn,
    GoogleAuthIn,
    LoginIn,
    OtpRequestIn,
    OtpVerifyIn,
    RefreshIn,
    RegisterIn,
    UpdateMeIn,
)
from app.services import accounts, identity
from app.services.access import get_org_for_user, get_vendor_for_user
from app.services.serializers import user_dict

router = APIRouter(prefix="/auth", tags=["auth"])


def _cookie_settings() -> dict[str, Any]:
    settings = get_settings()
    common: dict[str, Any] = {
        "httponly": True,
        "secure": settings.cookie_secure,
        "samesite": "lax",
    }
    if settings.cookie_domain:
        common["domain"] = settings.cookie_domain
    return common


def set_auth_cookies(response: Response, session: accounts.IssuedSession) -> None:
    common = _cookie_settings()
    response.set_cookie(ACCESS_COOKIE, session.access_token, max_age=session.access_max_age, path="/", **common)
    response.set_cookie(
        REFRESH_COOKIE,
        session.refresh_token,
        max_age=session.refresh_max_age,
        path="/api/v1/auth",
        **common,
    )


def clear_auth_cookies(response: Response) -> None:
    common = _cookie_settings()
    response.delete_cookie(ACCESS_COOKIE, path="/", **common)
    response.delete_cookie(REFRESH_COOKIE, path="/api/v1/auth", **common)


def session_payload(db: Session, user: User) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "user": user_dict(user, db=db, include_permissions=True),
        "organisation": None,
        "vendor": None,
        "onboarding": {"required": False, "path": None},
    }
    account_type = user.account_type.value
    if account_type == "buyer":
        found = get_org_for_user(db, user.id)
        if found:
            org, member = found
            payload["organisation"] = {
                "id": str(org.id),
                "name": org.name,
                "city": org.city,
                "state": org.state,
                "role": member.role.value,
                "onboarding_completed": org.onboarding_completed,
            }
        else:
            payload["onboarding"] = {"required": True, "path": "/onboarding/buyer"}
    elif account_type == "vendor":
        found_vendor = get_vendor_for_user(db, user.id)
        if found_vendor:
            vendor, member = found_vendor
            accounts.refresh_vendor_verification(vendor)
            payload["vendor"] = {
                "id": str(vendor.id),
                "display_name": vendor.display_name,
                "city": vendor.city,
                "state": vendor.state,
                "verification_status": vendor.verification_status.value,
                "role": member.role,
                "onboarding_completed": vendor.onboarding_completed,
            }
        else:
            payload["onboarding"] = {"required": True, "path": "/onboarding/vendor"}
    elif account_type == "admin":
        payload["onboarding"] = {"required": False, "path": "/admin"}
    return payload


@router.post("/register", status_code=201)
def register(data: RegisterIn, request: Request, response: Response, db: DbSession) -> dict[str, Any]:
    enforce_rate_limit(request, "auth.register", limit=10, window_seconds=3600)
    session = accounts.register_user(
        db, data, ip_address=client_ip(request), user_agent=request.headers.get("user-agent")
    )
    set_auth_cookies(response, session)
    return session_payload(db, session.user)


@router.post("/login")
def login(data: LoginIn, request: Request, response: Response, db: DbSession) -> dict[str, Any]:
    enforce_rate_limit(request, "auth.login.ip", limit=30, window_seconds=300)
    enforce_rate_limit(request, "auth.login.email", limit=10, window_seconds=300, subject=data.email.lower())
    session = accounts.login_user(
        db,
        email=data.email,
        password=data.password,
        ip_address=client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    set_auth_cookies(response, session)
    return session_payload(db, session.user)


@router.post("/otp/request")
def request_otp(data: OtpRequestIn, request: Request, db: DbSession) -> dict[str, Any]:
    enforce_rate_limit(request, "auth.otp.ip", limit=20, window_seconds=300)
    enforce_rate_limit(request, "auth.otp.email", limit=5, window_seconds=300, subject=str(data.email))
    return identity.request_otp(db, data, ip_address=client_ip(request))


@router.post("/otp/verify")
def verify_otp(data: OtpVerifyIn, request: Request, response: Response, db: DbSession) -> dict[str, Any]:
    enforce_rate_limit(request, "auth.otp.verify.ip", limit=30, window_seconds=300)
    enforce_rate_limit(request, "auth.otp.verify.email", limit=10, window_seconds=300, subject=str(data.email))
    session = identity.verify_otp(
        db,
        data,
        ip_address=client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    set_auth_cookies(response, session)
    return session_payload(db, session.user)


@router.post("/google")
def google_sign_in(data: GoogleAuthIn, request: Request, response: Response, db: DbSession) -> dict[str, Any]:
    enforce_rate_limit(request, "auth.google.ip", limit=30, window_seconds=300)
    session = identity.google_login(
        db,
        data,
        ip_address=client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    set_auth_cookies(response, session)
    return session_payload(db, session.user)


@router.post("/refresh")
def refresh(request: Request, response: Response, db: DbSession, data: RefreshIn | None = None) -> dict[str, Any]:
    raw = request.cookies.get(REFRESH_COOKIE)
    if not raw and data is not None and data.refresh_token:
        raw = data.refresh_token
    if not raw:
        raise AuthError("Session has expired. Please sign in again.", code="REFRESH_TOKEN_MISSING")
    session = accounts.refresh_session(
        db, raw, ip_address=client_ip(request), user_agent=request.headers.get("user-agent")
    )
    set_auth_cookies(response, session)
    return session_payload(db, session.user)


@router.post("/logout")
def logout(request: Request, response: Response, db: DbSession, data: RefreshIn | None = None) -> dict[str, bool]:
    raw = request.cookies.get(REFRESH_COOKIE)
    if not raw and data is not None and data.refresh_token:
        raw = data.refresh_token
    accounts.logout_session(db, raw)
    clear_auth_cookies(response)
    return {"ok": True}


@router.get("/me")
def me(auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    return session_payload(db, auth.user)


@router.patch("/me")
def update_me(data: UpdateMeIn, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    user = accounts.update_me(db, auth, data)
    return session_payload(db, user)


@router.post("/me/password")
def change_password(
    data: ChangePasswordIn, request: Request, response: Response, auth: CurrentAuth, db: DbSession
) -> dict[str, bool]:
    enforce_rate_limit(request, "auth.password", limit=10, window_seconds=3600, subject=str(auth.user.id))
    accounts.change_password(db, auth, current_password=data.current_password, new_password=data.new_password)
    clear_auth_cookies(response)
    return {"ok": True}


@router.post("/invitations/{token}/accept")
def accept_invitation(token: str, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    member = accounts.accept_invitation(db, auth, token)
    payload = session_payload(db, auth.user)
    payload["accepted_member_id"] = str(member.id)
    return payload
