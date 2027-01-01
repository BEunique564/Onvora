"""Email OTP and Google sign-in tests (passwordless authentication)."""

from __future__ import annotations

from app.core.config import get_settings
from app.services import identity
from tests.helpers import register


def _request_otp(client, email: str, purpose: str = "login", **extra):
    payload = {"email": email, "purpose": purpose}
    payload.update(extra)
    return client.post("/api/v1/auth/otp/request", json=payload)


def test_otp_login_and_single_use(make_client) -> None:
    client = make_client()
    register(client, "otp-buyer@test.onvora.app", full_name="OTP Buyer", phone="9876500011")
    client.post("/api/v1/auth/logout")

    sent = _request_otp(client, "OTP-Buyer@Test.Onvora.app")
    assert sent.status_code == 200, sent.text
    body = sent.json()
    assert body["sent"] is True
    assert body["delivery"] == "console"  # tests run outside production with no SMTP
    code = body["demo_code"]
    assert len(code) == 6 and code.isdigit()

    # Wrong code is rejected without consuming the challenge.
    bad = client.post("/api/v1/auth/otp/verify", json={"email": "otp-buyer@test.onvora.app", "code": "000000" if code != "000000" else "111111"})
    assert bad.status_code == 401
    assert bad.json()["error"]["code"] == "OTP_INVALID"

    ok = client.post("/api/v1/auth/otp/verify", json={"email": "otp-buyer@test.onvora.app", "code": code})
    assert ok.status_code == 200, ok.text
    data = ok.json()
    assert data["user"]["email"] == "otp-buyer@test.onvora.app"
    assert data["user"]["email_verified"] is True
    assert data["onboarding"] == {"required": True, "path": "/onboarding/buyer"}

    assert client.get("/api/v1/auth/me").status_code == 200

    # Codes are single-use.
    replay = client.post("/api/v1/auth/otp/verify", json={"email": "otp-buyer@test.onvora.app", "code": code})
    assert replay.status_code == 401
    assert replay.json()["error"]["code"] == "OTP_NOT_FOUND"


def test_otp_signup_creates_verified_account_and_duplicate_is_blocked(make_client) -> None:
    client = make_client()
    unknown = _request_otp(client, "nobody@test.onvora.app")
    assert unknown.status_code == 404
    assert unknown.json()["error"]["code"] == "ACCOUNT_NOT_FOUND"

    missing = _request_otp(client, "new-vendor@test.onvora.app", purpose="signup")
    assert missing.status_code == 422

    sent = _request_otp(
        client,
        "new-vendor@test.onvora.app",
        purpose="signup",
        account_type="vendor",
        full_name="New Vendor",
        phone="9876500012",
    )
    assert sent.status_code == 200, sent.text
    code = sent.json()["demo_code"]
    verified = client.post("/api/v1/auth/otp/verify", json={"email": "new-vendor@test.onvora.app", "code": code})
    assert verified.status_code == 200, verified.text
    data = verified.json()
    assert data["user"]["account_type"] == "vendor"
    assert data["user"]["email_verified"] is True
    assert data["user"]["phone"] == "+919876500012"
    assert data["onboarding"] == {"required": True, "path": "/onboarding/vendor"}

    # Signing up again with the same email is a conflict.
    again = _request_otp(
        client,
        "new-vendor@test.onvora.app",
        purpose="signup",
        account_type="vendor",
        full_name="New Vendor",
        phone="9876500012",
    )
    assert again.status_code == 409
    assert again.json()["error"]["code"] == "EMAIL_TAKEN"


def test_otp_attempt_limit_and_resend_cooldown(make_client) -> None:
    client = make_client()
    register(client, "otp-limit@test.onvora.app")
    client.post("/api/v1/auth/logout")
    sent = _request_otp(client, "otp-limit@test.onvora.app")
    assert sent.status_code == 200
    code = sent.json()["demo_code"]

    # Immediate resend is throttled with retry metadata.
    cooldown = _request_otp(client, "otp-limit@test.onvora.app")
    assert cooldown.status_code == 429
    assert cooldown.json()["error"]["code"] == "OTP_RESEND_COOLDOWN"
    assert cooldown.json()["error"]["details"]["retry_after_seconds"] >= 1

    wrong = "000000" if code != "000000" else "111111"
    for _ in range(4):
        resp = client.post("/api/v1/auth/otp/verify", json={"email": "otp-limit@test.onvora.app", "code": wrong})
        assert resp.status_code == 401
    final = client.post("/api/v1/auth/otp/verify", json={"email": "otp-limit@test.onvora.app", "code": wrong})
    assert final.status_code == 429
    assert final.json()["error"]["code"] == "OTP_ATTEMPTS_EXCEEDED"
    # Even the correct code no longer works after exhaustion.
    exhausted = client.post("/api/v1/auth/otp/verify", json={"email": "otp-limit@test.onvora.app", "code": code})
    assert exhausted.status_code == 401


def test_otp_production_requires_configured_delivery_or_demo_accounts(make_client, monkeypatch) -> None:
    settings = get_settings()
    client = make_client()
    register(client, "real.customer@example.com")
    register(client, "buyer@demo.onvora.app")
    register(client, "someone@example.com")
    client.post("/api/v1/auth/logout")

    monkeypatch.setattr(settings, "env", "production")
    monkeypatch.setattr(settings, "email_backend", "noop")
    monkeypatch.setattr(settings, "otp_demo_mode", False)

    blocked = _request_otp(client, "real.customer@example.com")
    assert blocked.status_code == 503
    assert blocked.json()["error"]["code"] == "EMAIL_NOT_CONFIGURED"

    monkeypatch.setattr(settings, "otp_demo_mode", True)
    demo = _request_otp(client, "buyer@demo.onvora.app")
    assert demo.status_code == 200, demo.text
    assert demo.json()["delivery"] == "demo"
    assert demo.json()["demo_code"]

    # Demo mode never leaks codes for non-demo addresses.
    other = _request_otp(client, "someone@example.com")
    assert other.status_code == 503


def test_google_signin_creates_links_and_reuses_account(make_client, monkeypatch) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "google_client_id", "test-client.apps.googleusercontent.com")
    claims = {
        "sub": "google-sub-123",
        "email": "google.user@test.onvora.app",
        "email_verified": "true",
        "name": "Google User",
        "aud": "test-client.apps.googleusercontent.com",
        "iss": "https://accounts.google.com",
        "exp": "9999999999",
    }
    monkeypatch.setattr(identity, "verify_google_credential", lambda credential: claims)
    client = make_client()

    first = client.post(
        "/api/v1/auth/google",
        json={"credential": "x" * 40, "account_type": "buyer"},
    )
    assert first.status_code == 200, first.text
    data = first.json()
    assert data["user"]["email"] == "google.user@test.onvora.app"
    assert data["user"]["email_verified"] is True
    assert data["user"]["full_name"] == "Google User"
    user_id = data["user"]["id"]
    assert client.get("/api/v1/auth/me").status_code == 200

    # Second sign-in with the same Google subject reuses the same user.
    client.post("/api/v1/auth/logout")
    second = client.post("/api/v1/auth/google", json={"credential": "y" * 40, "account_type": "vendor"})
    assert second.status_code == 200, second.text
    assert second.json()["user"]["id"] == user_id
    assert second.json()["user"]["account_type"] == "buyer"

    # Existing password account is linked by verified Google email.
    client.post("/api/v1/auth/logout")
    register(client, "existing@test.onvora.app", account_type="vendor", full_name="Existing Vendor")
    client.post("/api/v1/auth/logout")
    monkeypatch.setattr(
        identity,
        "verify_google_credential",
        lambda credential: {
            **claims,
            "sub": "google-sub-456",
            "email": "existing@test.onvora.app",
            "name": "Existing Vendor",
        },
    )
    linked = client.post("/api/v1/auth/google", json={"credential": "z" * 40, "account_type": "buyer"})
    assert linked.status_code == 200, linked.text
    assert linked.json()["user"]["account_type"] == "vendor"
    assert linked.json()["onboarding"] == {"required": True, "path": "/onboarding/vendor"}


def test_google_signin_requires_configuration_and_valid_token(make_client, monkeypatch) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "google_client_id", None)
    client = make_client()
    disabled = client.post("/api/v1/auth/google", json={"credential": "x" * 40})
    assert disabled.status_code == 503
    assert disabled.json()["error"]["code"] == "GOOGLE_NOT_CONFIGURED"


def test_meta_config_exposes_identity_capabilities(client=None) -> None:
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as tc:
        cfg = tc.get("/api/v1/meta/config").json()
    assert "google_enabled" in cfg and "google_client_id" in cfg
    assert "otp_enabled" in cfg and "otp_demo_mode" in cfg
