"""Catalogue, verification, organisation membership, invitations, saved vendors and uploads."""

from __future__ import annotations

from app.core.db import SessionLocal
from app.models.core import User
from app.models.enums import AccountType, AdminScope
from tests.helpers import (
    PASSWORD,
    create_and_publish_request,
    login,
    onboard_buyer,
    onboard_vendor,
    quote_payload,
    register,
)

DEMO_PDF = b"%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n"


def _make_admin(email: str = "admin-feat@test.onvora.app") -> None:
    from app.core.security import hash_password

    with SessionLocal() as db:
        db.add(
            User(
                email=email,
                password_hash=hash_password(PASSWORD),
                full_name="Feature Admin",
                phone="9000000002",
                account_type=AccountType.ADMIN,
                admin_scope=AdminScope.OWNER,
                is_active=True,
                email_verified=True,
            )
        )
        db.commit()


def test_vendor_catalogue_crud_and_public_directory(make_client, categories) -> None:
    cat_id = categories["office-furniture"]
    vendor = make_client()
    register(vendor, "catalogue@test.onvora.app", account_type="vendor", phone="9876500301")
    onboarded = onboard_vendor(vendor, [cat_id], name="Catalogue Vendor (Demo)")
    vendor_id = onboarded["id"]
    assert onboarded["verification_status"] == "not_submitted"

    created = vendor.post(
        "/api/v1/vendors/me/catalogue",
        json={
            "kind": "product",
            "category_id": cat_id,
            "name": "Mesh Chair (Demo)",
            "description": "Ergonomic chair with adjustable lumbar support",
            "unit": "units",
            "indicative_price": "8500.00",
            "specifications": {"back": "mesh", "warranty_months": 24},
        },
    )
    assert created.status_code == 201, created.text
    item = created.json()
    assert item["indicative_price"] == 8500.0
    item_id = item["id"]

    updated = vendor.patch(
        f"/api/v1/vendors/me/catalogue/{item_id}",
        json={"name": "Mesh Chair Pro (Demo)", "indicative_price": "9200.50"},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["name"] == "Mesh Chair Pro (Demo)"
    assert updated.json()["indicative_price"] == 9200.5

    listing = vendor.get("/api/v1/vendors/me/catalogue").json()
    assert listing["total"] == 1
    assert listing["items"][0]["category_name"] == "Office Furniture & Seating"

    # Update vendor profile (capabilities)
    profile_update = vendor.patch(
        "/api/v1/vendors/me",
        json={
            "description": "We manufacture and install premium ergonomic office furniture across India with a 24 month warranty.",
            "delivery_capabilities": "Pan-India delivery within 10-14 days",
            "installation_capabilities": "On-site installation by trained technicians",
            "warranty_support": "24 month on-site warranty",
        },
    )
    assert profile_update.status_code == 200, profile_update.text
    assert profile_update.json()["delivery_capabilities"].startswith("Pan-India")

    # Public directory shows the vendor, hides contact details for anonymous visitors
    anon = make_client(origin=None)
    public_list = anon.get("/api/v1/vendors?category_id=" + cat_id)
    assert public_list.status_code == 200
    assert any(v["id"] == vendor_id for v in public_list.json()["items"])
    found = next(v for v in public_list.json()["items"] if v["id"] == vendor_id)
    assert found["contact_visible"] is False
    assert "contact_email" not in found
    public_detail = anon.get(f"/api/v1/vendors/{vendor_id}")
    assert public_detail.status_code == 200
    assert public_detail.json()["contact_visible"] is False
    assert len(public_detail.json()["catalogue"]) == 1

    # Delete catalogue item
    deleted = vendor.delete(f"/api/v1/vendors/me/catalogue/{item_id}")
    assert deleted.status_code == 200
    assert vendor.get("/api/v1/vendors/me/catalogue").json()["total"] == 0


def test_verification_submission_and_admin_review(make_client, categories) -> None:
    cat_id = categories["office-furniture"]
    vendor = make_client()
    register(vendor, "verify@test.onvora.app", account_type="vendor", phone="9876500302")
    onboarded = onboard_vendor(vendor, [cat_id], name="Verify Vendor (Demo)")
    vendor_id = onboarded["id"]

    # Disallowed file type is rejected before storage
    bad_upload = vendor.post(
        "/api/v1/vendors/me/verifications",
        data={"document_type": "gst_certificate", "document_number": "27AAPFU0939F1ZV"},
        files={"file": ("malware.exe", b"MZ\x90\x00", "application/octet-stream")},
    )
    assert bad_upload.status_code in {400, 415, 422}

    submitted = vendor.post(
        "/api/v1/vendors/me/verifications",
        data={"document_type": "gst_certificate", "document_number": "27aapfu0939f1zv", "notes": "GST certificate"},
        files={"file": ("gst-certificate.pdf", DEMO_PDF, "application/pdf")},
    )
    assert submitted.status_code == 201, submitted.text
    record = submitted.json()
    assert record["status"] == "pending"
    assert record["document_number_masked"].endswith("1ZV")
    assert "27AAPFU0939F1ZV" not in record["document_number_masked"]
    assert vendor.get("/api/v1/vendors/me").json()["verification_status"] == "pending"

    _make_admin()
    admin = make_client()
    login(admin, "admin-feat@test.onvora.app")

    queue = admin.get("/api/v1/admin/verifications?status=pending")
    assert queue.status_code == 200, queue.text
    assert any(item["id"] == record["id"] for item in queue.json()["items"])

    # Admin can fetch a signed document link and download the private file
    doc_link = admin.get(f"/api/v1/admin/verifications/{record['id']}/document")
    assert doc_link.status_code == 200, doc_link.text
    download = make_client(origin=None).get(doc_link.json()["url"])
    assert download.status_code == 200
    assert download.content == DEMO_PDF

    # Vendors themselves cannot access admin review endpoints
    assert vendor.post(
        f"/api/v1/admin/verifications/{record['id']}/review",
        json={"outcome": "verified", "reason": "Self approval"},
    ).status_code == 403

    approved = admin.post(
        f"/api/v1/admin/verifications/{record['id']}/review",
        json={"outcome": "verified", "reason": "GSTIN verified against records"},
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "verified"
    assert approved.json()["vendor"]["verification_status"] == "verified"

    # Vendor is now verified and the directory reflects it
    vendor_profile = vendor.get("/api/v1/vendors/me").json()
    assert vendor_profile["verified"] is True
    assert vendor_profile["verification_status"] == "verified"
    listing = vendor.get("/api/v1/vendors?verified_only=true").json()
    assert any(v["id"] == vendor_id for v in listing["items"])
    # Vendor receives a notification about the decision
    notes = vendor.get("/api/v1/notifications").json()
    assert any("verif" in (n["title"] or "").lower() for n in notes["items"])


def test_organisation_invitations_roles_and_removal(make_client, categories) -> None:
    cat_id = categories["office-furniture"]
    admin_buyer = make_client()
    register(admin_buyer, "orgadmin@test.onvora.app", account_type="buyer", phone="9876500303")
    org = onboard_buyer(admin_buyer, [cat_id], name="Team Buyer Org (Demo)")
    org_id = org["id"]

    me = admin_buyer.get("/api/v1/organisations/me").json()
    assert me["my_role"] == "org_admin"
    assert "org.invite" in me["my_permissions"]

    invite = admin_buyer.post(
        "/api/v1/organisations/me/invitations",
        json={"email": "teammate@test.onvora.app", "role": "org_member"},
    )
    assert invite.status_code == 201, invite.text
    invite_body = invite.json()
    invite_link = invite_body["invite_link"]
    token = invite_link.rsplit("/", 1)[-1]
    assert invite_body["invitation"]["status"] == "pending"

    # Duplicate pending invite is blocked
    dup = admin_buyer.post(
        "/api/v1/organisations/me/invitations",
        json={"email": "teammate@test.onvora.app", "role": "org_member"},
    )
    assert dup.status_code == 409

    # A different user cannot accept someone else's invitation
    stranger = make_client()
    register(stranger, "stranger@test.onvora.app", account_type="buyer", phone="9876500304")
    wrong = stranger.post(f"/api/v1/auth/invitations/{token}/accept")
    assert wrong.status_code == 403
    assert wrong.json()["error"]["code"] == "INVITATION_EMAIL_MISMATCH"

    # Teammate registers (fresh account) and accepts
    teammate = make_client()
    register(teammate, "teammate@test.onvora.app", account_type="buyer", phone="9876500305")
    assert teammate.get("/api/v1/requests").status_code == 403  # not onboarded yet
    accepted = teammate.post(f"/api/v1/auth/invitations/{token}/accept")
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["organisation"]["id"] == org_id
    assert accepted.json()["onboarding"]["required"] is False

    # Member lacks admin-only permissions
    assert teammate.get("/api/v1/organisations/me").status_code == 200
    assert teammate.get("/api/v1/requests").status_code == 200
    assert (
        teammate.post(
            "/api/v1/organisations/me/invitations",
            json={"email": "x@test.onvora.app", "role": "org_member"},
        ).status_code
        == 403
    )
    assert teammate.delete(f"/api/v1/organisations/me/members/{org_id}").status_code in {403, 404}

    members = admin_buyer.get("/api/v1/organisations/me/members").json()
    assert len(members["items"]) == 2
    teammate_member = next(m for m in members["items"] if m["email"] == "teammate@test.onvora.app")
    assert teammate_member["role"] == "org_member"

    # Promote to org_admin; users cannot change their own role
    promoted = admin_buyer.patch(
        f"/api/v1/organisations/me/members/{teammate_member['id']}", json={"role": "org_admin"}
    )
    assert promoted.status_code == 200, promoted.text
    self_member = next(m for m in members["items"] if m["is_self"])
    self_change = admin_buyer.patch(
        f"/api/v1/organisations/me/members/{self_member['id']}", json={"role": "org_member"}
    )
    assert self_change.status_code == 422
    assert self_change.json()["error"]["code"] == "CANNOT_CHANGE_OWN_ROLE"
    # The new admin demotes the original admin, then cannot remove themselves (last admin)
    demoted = teammate.patch(
        f"/api/v1/organisations/me/members/{self_member['id']}", json={"role": "org_member"}
    )
    assert demoted.status_code == 200, demoted.text
    last_admin_remove = teammate.delete(f"/api/v1/organisations/me/members/{teammate_member['id']}")
    assert last_admin_remove.status_code in {409, 422}
    # Demoted member can no longer invite teammates
    assert (
        admin_buyer.post(
            "/api/v1/organisations/me/invitations",
            json={"email": "another@test.onvora.app", "role": "org_member"},
        ).status_code
        == 403
    )
    # Teammate removes the original admin (now a member)
    removed = teammate.delete(f"/api/v1/organisations/me/members/{self_member['id']}")
    assert removed.status_code == 200, removed.text
    assert admin_buyer.get("/api/v1/organisations/me").status_code == 403
    assert admin_buyer.get("/api/v1/requests").status_code == 403


def test_saved_vendors_and_request_invitations(make_client, categories) -> None:
    cat_id = categories["office-furniture"]
    buyer = make_client()
    vendor = make_client()
    other_vendor = make_client()
    register(buyer, "saver@test.onvora.app", account_type="buyer", phone="9876500306")
    register(vendor, "invited@test.onvora.app", account_type="vendor", phone="9876500307")
    register(other_vendor, "notinvited@test.onvora.app", account_type="vendor", phone="9876500308")
    onboard_buyer(buyer, [cat_id], name="Saver Buyer (Demo)")
    vendor_row = onboard_vendor(vendor, [cat_id], name="Invited Vendor (Demo)")
    onboard_vendor(other_vendor, [cat_id], name="Bystander Vendor (Demo)")

    # Save / unsave / list
    saved = buyer.post(f"/api/v1/vendors/{vendor_row['id']}/save")
    assert saved.status_code == 201
    assert buyer.post(f"/api/v1/vendors/{vendor_row['id']}/save").status_code == 409
    saved_list = buyer.get("/api/v1/vendors/saved").json()
    assert saved_list["total"] == 1
    assert saved_list["items"][0]["id"] == vendor_row["id"]
    assert saved_list["items"][0]["contact_visible"] is True
    detail = buyer.get(f"/api/v1/vendors/{vendor_row['id']}").json()
    assert detail["is_saved"] is True
    assert buyer.delete(f"/api/v1/vendors/{vendor_row['id']}/save").status_code == 200
    assert buyer.get("/api/v1/vendors/saved").json()["total"] == 0

    # Private request with explicit invitation to one vendor only
    request = create_and_publish_request(buyer, cat_id, visibility="private")
    request_id = request["id"]
    invite = buyer.post(
        f"/api/v1/requests/{request_id}/invitations",
        json={"vendor_ids": [vendor_row["id"]], "message": "We would value your quote."},
    )
    assert invite.status_code == 201, invite.text
    assert invite.json()["created"] == 1
    assert invite.json()["items"][0]["status"] == "invited"

    # Invited vendor sees the private request; the other vendor does not
    opps = vendor.get("/api/v1/opportunities").json()
    card = next((i for i in opps["items"] if i["id"] == request_id), None)
    assert card is not None
    assert card["invitation"]["status"] == "invited"
    assert card["can_quote"] is True
    assert other_vendor.get(f"/api/v1/opportunities/{request_id}").status_code == 404
    assert all(i["id"] != request_id for i in other_vendor.get("/api/v1/opportunities").json()["items"])

    # Notification delivered to invited vendor
    notes = vendor.get("/api/v1/notifications").json()
    assert any(n["type"] == "invitation" for n in notes["items"])
    unread_before = notes["unread_count"]
    assert unread_before >= 1

    # Vendor accepts the invitation
    accepted = vendor.post(f"/api/v1/opportunities/{request_id}/invitation/accept")
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["status"] == "accepted"

    # Inviting again for same vendor is idempotent (no new invitation created)
    again = buyer.post(
        f"/api/v1/requests/{request_id}/invitations",
        json={"vendor_ids": [vendor_row["id"]], "message": "Reminder"},
    )
    assert again.status_code in {200, 201}
    assert again.json()["created"] == 0
    # An already-accepted invitation cannot be declined afterwards
    declined = vendor.post(f"/api/v1/opportunities/{request_id}/invitation/decline")
    assert declined.status_code == 409
    assert declined.json()["error"]["code"] == "INVITATION_ALREADY_RESPONDED"

    # Vendor can quote after accepting
    quote = vendor.post(f"/api/v1/opportunities/{request_id}/quotes", json=quote_payload())
    assert quote.status_code == 201, quote.text


def test_upload_validation_limits_and_admin_user_status(make_client, categories) -> None:
    cat_id = categories["office-furniture"]
    buyer = make_client()
    register(buyer, "uploader@test.onvora.app", account_type="buyer", phone="9876500309")
    onboard_buyer(buyer, [cat_id], name="Uploader Buyer (Demo)")
    req = buyer.post(
        "/api/v1/requests",
        json={
            "title": "Upload test requirement (Test)",
            "request_type": "rfq",
            "procurement_kind": "product",
            "category_id": cat_id,
            "description": "Requirement used to verify attachment validation rules.",
            "quantity": "5",
            "unit": "units",
            "delivery_location_city": "Mumbai",
            "delivery_location_state": "Maharashtra",
            "quotation_deadline": "2099-01-01T00:00:00Z",
        },
    )
    assert req.status_code == 201, req.text
    request_id = req.json()["id"]

    # Blocked extension
    blocked = buyer.post(
        f"/api/v1/requests/{request_id}/attachments",
        files={"file": ("script.php", b"<?php echo 1; ?>", "application/x-php")},
    )
    assert blocked.status_code in {400, 415, 422}

    # Spoofed content type (valid extension, wrong magic bytes)
    spoofed = buyer.post(
        f"/api/v1/requests/{request_id}/attachments",
        files={"file": ("fake.pdf", b"this is definitely not a pdf", "application/pdf")},
    )
    assert spoofed.status_code in {400, 415, 422}

    # Valid document upload and delete while draft
    ok = buyer.post(
        f"/api/v1/requests/{request_id}/attachments",
        files={"file": ("specs.pdf", DEMO_PDF, "application/pdf")},
    )
    assert ok.status_code == 201, ok.text
    doc_id = ok.json()["id"]
    assert buyer.delete(f"/api/v1/requests/{request_id}/attachments/{doc_id}").status_code == 200
    assert buyer.get(f"/api/v1/requests/{request_id}").json()["attachments"] == []

    # Admin user management: deactivate a user and verify access is revoked
    _make_admin()
    admin = make_client()
    login(admin, "admin-feat@test.onvora.app")
    users = admin.get("/api/v1/admin/users?q=uploader@test.onvora.app").json()
    assert users["total"] == 1
    user_id = users["items"][0]["id"]
    deactivated = admin.patch(f"/api/v1/admin/users/{user_id}/status", json={"is_active": False})
    assert deactivated.status_code == 200, deactivated.text
    assert deactivated.json()["is_active"] is False
    denied = buyer.get("/api/v1/auth/me")
    assert denied.status_code == 401

    # Admin cannot deactivate their own account
    admin_id = admin.get("/api/v1/auth/me").json()["user"]["id"]
    self_deactivate = admin.patch(f"/api/v1/admin/users/{admin_id}/status", json={"is_active": False})
    assert self_deactivate.status_code in {403, 409, 422}
