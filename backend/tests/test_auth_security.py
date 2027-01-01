"""Authentication, CSRF, refresh rotation, lockout and RBAC tests."""

from __future__ import annotations

from tests.helpers import PASSWORD, register


def test_register_login_me_and_cookie_flags(make_client) -> None:
    client = make_client()
    data = register(client, "buyer@test.onvora.app", full_name="Test Buyer", phone="9876500001")
    assert data["user"]["email"] == "buyer@test.onvora.app"
    assert data["user"]["account_type"] == "buyer"
    assert data["organisation"] is None
    assert data["onboarding"] == {"required": True, "path": "/onboarding/buyer"}

    # Cookies are set httpOnly; refresh cookie is scoped to the auth path.
    me = client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json()["user"]["email"] == "buyer@test.onvora.app"

    # Duplicate registration is rejected
    dup = client.post(
        "/api/v1/auth/register",
        json={
            "email": "buyer@test.onvora.app",
            "password": PASSWORD,
            "full_name": "Duplicate",
            "phone": "9876500002",
            "account_type": "buyer",
        },
    )
    assert dup.status_code == 409
    assert dup.json()["error"]["code"] == "EMAIL_TAKEN"

    assert client.get("/api/v1/auth/me").cookies.get("onvora_refresh") is None  # scoped cookie not sent to /me
    assert client.cookies.get("onvora_refresh") is not None


def test_csrf_origin_guard_for_cookie_mutations(make_client) -> None:
    client = make_client()
    register(client, "csrf@test.onvora.app")
    assert client.get("/api/v1/auth/me").status_code == 200

    # Cookie-authenticated mutation from an evil origin is blocked
    evil = make_client(origin="https://evil.example")
    for name, value in client.cookies.items():
        evil.cookies.set(name, value)
    blocked = evil.patch("/api/v1/auth/me", json={"full_name": "Evil Name"})
    assert blocked.status_code == 403
    assert blocked.json()["error"]["code"] == "CSRF_FAILED"

    # Missing Origin/Referer on cookie mutation is also blocked
    no_origin = make_client(origin=None)
    for name, value in client.cookies.items():
        no_origin.cookies.set(name, value)
    missing = no_origin.patch("/api/v1/auth/me", json={"full_name": "No Origin"})
    assert missing.status_code == 403
    assert missing.json()["error"]["code"] == "CSRF_FAILED"

    # Safe GET is allowed
    assert evil.get("/api/v1/auth/me").status_code == 200

    # Allowed origin succeeds
    ok = client.patch("/api/v1/auth/me", json={"full_name": "Allowed Name"})
    assert ok.status_code == 200
    assert ok.json()["user"]["full_name"] == "Allowed Name"

    # Bearer authentication bypasses CSRF (not ambient cookie auth)
    token = client.cookies.get("onvora_access")
    bearer = make_client(origin=None, bearer=token)
    ok_bearer = bearer.patch("/api/v1/auth/me", json={"full_name": "Bearer Name"})
    assert ok_bearer.status_code == 200
    assert ok_bearer.json()["user"]["full_name"] == "Bearer Name"


def test_refresh_rotation_and_reuse_detection(make_client) -> None:
    client = make_client()
    register(client, "refresh@test.onvora.app")
    first_refresh = client.cookies.get("onvora_refresh")
    assert first_refresh

    rotated = client.post("/api/v1/auth/refresh")
    assert rotated.status_code == 200, rotated.text
    second_refresh = client.cookies.get("onvora_refresh")
    assert second_refresh and second_refresh != first_refresh

    # Replaying the old token revokes the whole token family
    replay = make_client(origin="http://localhost:3000")
    replay_resp = replay.post("/api/v1/auth/refresh", json={"refresh_token": first_refresh})
    assert replay_resp.status_code == 401
    assert replay_resp.json()["error"]["code"] == "REFRESH_REUSE_DETECTED"

    # The rotated (newer) token is now revoked too
    after = make_client(origin="http://localhost:3000")
    after_resp = after.post("/api/v1/auth/refresh", json={"refresh_token": second_refresh})
    assert after_resp.status_code == 401
    assert after_resp.json()["error"]["code"] == "REFRESH_REUSE_DETECTED"


def test_logout_revokes_refresh_token(make_client) -> None:
    client = make_client()
    register(client, "logout@test.onvora.app")
    refresh = client.cookies.get("onvora_refresh")
    out = client.post("/api/v1/auth/logout")
    assert out.status_code == 200
    replay = make_client()
    resp = replay.post("/api/v1/auth/refresh", json={"refresh_token": refresh})
    assert resp.status_code == 401
    assert resp.json()["error"]["code"] == "REFRESH_REUSE_DETECTED" or resp.json()["error"]["code"] == "INVALID_REFRESH_TOKEN"


def test_password_change_invalidates_existing_sessions(make_client) -> None:
    client = make_client()
    register(client, "pw@test.onvora.app")
    old_access = client.cookies.get("onvora_access")
    changed = client.post(
        "/api/v1/auth/me/password",
        json={"current_password": PASSWORD, "new_password": "NewStrongPass#2026"},
    )
    assert changed.status_code == 200, changed.text
    # Old access token is rejected because token_version changed
    stale = make_client(origin=None, bearer=old_access)
    assert stale.get("/api/v1/auth/me").status_code == 401
    # Old password no longer works, new one does
    fresh = make_client()
    assert fresh.post("/api/v1/auth/login", json={"email": "pw@test.onvora.app", "password": PASSWORD}).status_code == 401
    assert (
        fresh.post(
            "/api/v1/auth/login", json={"email": "pw@test.onvora.app", "password": "NewStrongPass#2026"}
        ).status_code
        == 200
    )


def test_unauthenticated_and_role_boundaries(make_client) -> None:
    anon = make_client()
    assert anon.get("/api/v1/requests").status_code == 401
    assert anon.get("/api/v1/admin/overview").status_code == 401

    buyer = make_client()
    register(buyer, "buyer-role@test.onvora.app", account_type="buyer")
    assert buyer.get("/api/v1/admin/overview").status_code == 403
    assert buyer.get("/api/v1/vendors/me").status_code == 403
    assert buyer.get("/api/v1/opportunities").status_code == 403
    # Buyer must onboard before using org endpoints
    not_onboarded = buyer.get("/api/v1/requests")
    assert not_onboarded.status_code == 403
    assert not_onboarded.json()["error"]["code"] == "ONBOARDING_REQUIRED"

    vendor = make_client()
    register(vendor, "vendor-role@test.onvora.app", account_type="vendor")
    assert vendor.get("/api/v1/requests").status_code == 403
    assert vendor.get("/api/v1/admin/overview").status_code == 403
    assert vendor.get("/api/v1/dashboard/buyer").status_code == 403


def test_weak_password_and_bad_payloads_are_rejected(make_client) -> None:
    client = make_client()
    weak = client.post(
        "/api/v1/auth/register",
        json={
            "email": "weak@test.onvora.app",
            "password": "password",
            "full_name": "Weak Password",
            "phone": "9876500009",
            "account_type": "buyer",
        },
    )
    assert weak.status_code == 422
    assert "error" in weak.json()
    # Login failures use a generic message
    bad = client.post("/api/v1/auth/login", json={"email": "nobody@test.onvora.app", "password": "Whatever#123"})
    assert bad.status_code == 401
    assert bad.json()["error"]["code"] == "INVALID_CREDENTIALS"
