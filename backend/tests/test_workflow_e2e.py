"""Full buyer -> vendor -> award -> contract -> delivery -> invoice -> payment -> review workflow."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from app.core.db import SessionLocal
from app.core.security import hash_password
from app.models.core import User
from app.models.enums import AccountType, AdminScope
from tests.helpers import (
    PASSWORD,
    add_catalogue_item,
    login,
    onboard_buyer,
    onboard_vendor,
    quote_payload,
    register,
    request_payload,
    submit_quote,
)

DEMO_PDF = b"%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n"


def _make_admin(email: str = "admin@test.onvora.app") -> None:
    with SessionLocal() as db:
        db.add(
            User(
                email=email,
                password_hash=hash_password(PASSWORD),
                full_name="Test Admin",
                phone="9000000001",
                account_type=AccountType.ADMIN,
                admin_scope=AdminScope.OWNER,
                is_active=True,
                email_verified=True,
            )
        )
        db.commit()


def test_full_procurement_lifecycle(make_client, categories) -> None:
    cat_id = categories["office-furniture"]
    buyer = make_client()
    vendor = make_client()

    register(buyer, "buyer-e2e@test.onvora.app", account_type="buyer", full_name="Buyer E2E", phone="9876500101")
    register(vendor, "vendor-e2e@test.onvora.app", account_type="vendor", full_name="Vendor E2E", phone="9876500102")
    org = onboard_buyer(buyer, [cat_id], name="E2E Buyer Pvt Ltd (Demo)")
    vendor_row = onboard_vendor(vendor, [cat_id], name="E2E Vendor Co (Demo)")
    add_catalogue_item(vendor, cat_id, name="E2E Ergonomic Chair (Demo)")

    # --- Create request with idempotency key -------------------------------------------
    headers = {"Idempotency-Key": "e2e-create-request-001"}
    create_payload = request_payload(cat_id)
    first = buyer.post("/api/v1/requests", json=create_payload, headers=headers)
    assert first.status_code == 201, first.text
    request = first.json()
    assert request["status"] == "draft"
    replay = buyer.post("/api/v1/requests", json=create_payload, headers=headers)
    assert replay.status_code == 201, replay.text
    assert replay.json()["id"] == request["id"]
    assert len(buyer.get("/api/v1/requests").json()["items"]) == 1
    request_id = request["id"]

    # Draft is not visible to vendors
    assert vendor.get(f"/api/v1/opportunities/{request_id}").status_code == 404

    # Upload an attachment and verify signed download link
    upload = buyer.post(
        f"/api/v1/requests/{request_id}/attachments",
        files={"file": ("spec-sheet.pdf", DEMO_PDF, "application/pdf")},
    )
    assert upload.status_code == 201, upload.text
    doc_id = upload.json()["id"]
    link = buyer.get(f"/api/v1/documents/{doc_id}/link")
    assert link.status_code == 200, link.text
    signed_url = link.json()["url"]
    download = make_client(origin=None).get(signed_url)
    assert download.status_code == 200
    assert download.content == DEMO_PDF
    assert "attachment" in download.headers["content-disposition"]
    assert download.headers["x-content-type-options"] == "nosniff"
    # Tampered token is rejected
    tampered = make_client(origin=None).get(f"/api/v1/files/{doc_id}/download?token=abc.def.ghi")
    assert tampered.status_code == 403
    # Unrelated vendor cannot obtain a link for a private draft's attachment
    assert vendor.get(f"/api/v1/documents/{doc_id}/link").status_code == 404

    # --- Publish -----------------------------------------------------------------------
    published = buyer.post(f"/api/v1/requests/{request_id}/publish", json={"confirmed": True})
    assert published.status_code == 200, published.text
    assert published.json()["status"] == "open"

    # Vendor discovers the request in opportunities with a recommendation match
    opps = vendor.get("/api/v1/opportunities")
    assert opps.status_code == 200
    listed = [item for item in opps.json()["items"] if item["id"] == request_id]
    assert len(listed) == 1
    assert listed[0]["match"] is not None
    assert listed[0]["match"]["score"] > 0
    assert listed[0]["can_quote"] is True
    detail = vendor.get(f"/api/v1/opportunities/{request_id}")
    assert detail.status_code == 200
    assert detail.json()["request"]["id"] == request_id

    # --- Quotation validation ----------------------------------------------------------
    bad_quote = vendor.post(
        f"/api/v1/opportunities/{request_id}/quotes",
        json=quote_payload(unit_price="1000.00", total_amount="1.00"),
    )
    assert bad_quote.status_code == 422
    assert bad_quote.json()["error"]["code"] == "QUOTE_TOTAL_MISMATCH"

    quote = submit_quote(vendor, request_id, quote_payload(unit_price="1000.00"))
    quote_id = quote["id"]
    assert quote["version_number"] == 1
    assert quote["items_subtotal"] == 10000.0
    assert quote["tax_amount"] == 1800.0
    assert quote["transport_amount"] == 500.0
    assert quote["total_amount"] == 12300.0
    assert quote["status"] == "submitted"

    # Duplicate active quotation is blocked
    dup = vendor.post(f"/api/v1/opportunities/{request_id}/quotes", json=quote_payload())
    assert dup.status_code == 409
    assert dup.json()["error"]["code"] == "QUOTE_ALREADY_SUBMITTED"

    # --- Revision creates immutable version 2 -----------------------------------------
    revised = vendor.post(
        f"/api/v1/quotations/{quote_id}/revise",
        json=quote_payload(unit_price="950.00", change_summary="Volume discount"),
    )
    assert revised.status_code == 200, revised.text
    assert revised.json()["version_number"] == 2
    assert revised.json()["total_amount"] == 11710.0
    versions = buyer.get(f"/api/v1/requests/{request_id}/quotes/{quote_id}/versions").json()
    assert [v["version_number"] for v in versions["items"]] == [2, 1]
    assert versions["items"][1]["total_amount"] == 12300.0

    # --- Comparison & AI analysis ------------------------------------------------------
    comparison = buyer.get(f"/api/v1/requests/{request_id}/comparison")
    assert comparison.status_code == 200, comparison.text
    comp = comparison.json()
    assert comp["request_id"] == request_id
    assert len(comp["quotes"]) == 1
    assert comp["quotes"][0]["total_amount"] == 11710.0
    assert "narrative" in comp and comp["narrative"]

    # --- Clarification, counter-offer and acceptance ----------------------------------
    question = buyer.post(
        f"/api/v1/quotations/{quote_id}/messages",
        json={"body": "Can you include delivery within 10 days?", "kind": "clarification"},
    )
    assert question.status_code == 201, question.text
    assert question.json()["sender_party"] == "buyer"

    counter = buyer.post(
        f"/api/v1/quotations/{quote_id}/counter-offers",
        json={"proposed_subtotal": "9000.00", "delivery_days": 10, "message": "Target price for 10 chairs."},
    )
    assert counter.status_code == 201, counter.text
    offer_id = counter.json()["id"]
    # Vendor cannot counter their own buyer's pending offer (only respond)
    accepted = vendor.post(f"/api/v1/quotations/counter-offers/{offer_id}/accept", json={})
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["status"] == "accepted"

    after_offer = buyer.get(f"/api/v1/quotations/{quote_id}").json()
    assert after_offer["version_number"] == 3
    assert after_offer["negotiated_adjustment"] == -500.0
    assert after_offer["subtotal"] == 9000.0
    assert after_offer["total_amount"] == 11120.0
    thread = buyer.get(f"/api/v1/quotations/{quote_id}/negotiation").json()
    assert len(thread["messages"]) >= 1

    # --- Award -------------------------------------------------------------------------
    award = buyer.post(f"/api/v1/requests/{request_id}/award", json={"quotation_id": quote_id})
    assert award.status_code == 200, award.text
    award_data = award.json()
    po = award_data["purchase_order"]
    contract = award_data["contract"]
    assert award_data["request"]["status"] == "awarded"
    assert po["status"] == "issued"
    assert po["total_amount"] == 11120.0
    assert contract["status"] == "pending_signature"
    assert contract["legal_disclaimer"]
    assert "PROCUREMENT AGREEMENT" in contract["body"]
    po_id = po["id"]
    contract_id = contract["id"]

    # --- Order acknowledgement & contract signatures ----------------------------------
    vendor_order = vendor.get(f"/api/v1/orders/{po_id}")
    assert vendor_order.status_code == 200
    assert vendor_order.json()["capabilities"]["can_acknowledge"] is True
    ack = vendor.post(f"/api/v1/orders/{po_id}/acknowledge")
    assert ack.status_code == 200, ack.text
    assert ack.json()["purchase_order"]["status"] == "acknowledged"

    buyer_sign = buyer.post(f"/api/v1/contracts/{contract_id}/sign")
    assert buyer_sign.status_code == 200, buyer_sign.text
    assert buyer_sign.json()["status"] == "signed_buyer"
    # Buyer cannot sign twice
    assert buyer.post(f"/api/v1/contracts/{contract_id}/sign").status_code == 409
    vendor_sign = vendor.post(f"/api/v1/contracts/{contract_id}/sign")
    assert vendor_sign.status_code == 200, vendor_sign.text
    assert vendor_sign.json()["status"] == "active"

    # --- Milestone delivery & confirmation --------------------------------------------
    order = buyer.get(f"/api/v1/orders/{po_id}").json()
    assert order["my_party"] == "buyer"
    assert len(order["milestones"]) == 1
    milestone_id = order["milestones"][0]["id"]
    # Buyer cannot mark vendor's milestone complete; vendor cannot confirm it
    assert buyer.post(f"/api/v1/milestones/{milestone_id}/update", json={"status": "completed"}).status_code in {403, 404}
    assert vendor.post(f"/api/v1/milestones/{milestone_id}/confirm").status_code in {403, 404}
    updated = vendor.post(f"/api/v1/milestones/{milestone_id}/update", json={"status": "completed", "notes": "Delivered"})
    assert updated.status_code == 200, updated.text
    assert updated.json()["status"] == "completed"
    confirmed = buyer.post(f"/api/v1/milestones/{milestone_id}/confirm")
    assert confirmed.status_code == 200, confirmed.text
    assert confirmed.json()["order_completed"] is True
    assert confirmed.json()["purchase_order_status"] == "completed"
    # Contract is completed when order completes
    assert buyer.get(f"/api/v1/orders/{po_id}").json()["contract"]["status"] == "completed"

    # --- Invoice & payment -------------------------------------------------------------
    invoice = vendor.post(f"/api/v1/orders/{po_id}/invoices", json={"notes": "Final invoice"})
    assert invoice.status_code == 201, invoice.text
    invoice_id = invoice.json()["id"]
    assert invoice.json()["total_amount"] == 11120.0
    assert invoice.json()["status"] == "issued"
    assert vendor.post(f"/api/v1/orders/{po_id}/invoices", json={}).status_code == 409

    # Overpayment is rejected
    over = buyer.post(
        f"/api/v1/invoices/{invoice_id}/payments",
        json={"amount": "999999.00", "method": "bank_transfer", "reference": "UTR-OVER"},
    )
    assert over.status_code == 422
    assert over.json()["error"]["code"] == "PAYMENT_EXCEEDS_BALANCE"

    payment = buyer.post(
        f"/api/v1/invoices/{invoice_id}/payments",
        json={"amount": "11120.00", "method": "bank_transfer", "reference": "UTR-E2E-0001"},
    )
    assert payment.status_code == 201, payment.text
    payment_id = payment.json()["payment"]["id"]
    assert payment.json()["payment"]["status"] == "recorded"
    assert payment.json()["invoice"]["status"] == "partially_paid"
    confirm = vendor.post(f"/api/v1/payments/{payment_id}/confirm")
    assert confirm.status_code == 200, confirm.text
    assert confirm.json()["payment"]["status"] == "confirmed"
    assert confirm.json()["invoice"]["status"] == "paid"

    # --- Review ------------------------------------------------------------------------
    review = buyer.post(
        f"/api/v1/orders/{po_id}/review",
        json={"rating": 5, "title": "Excellent delivery", "comment": "Delivered and installed on time."},
    )
    assert review.status_code == 201, review.text
    assert review.json()["rating"] == 5
    duplicate_review = buyer.post(
        f"/api/v1/orders/{po_id}/review",
        json={"rating": 4, "title": "Again", "comment": "Duplicate review should fail."},
    )
    assert duplicate_review.status_code == 409
    public_reviews = make_client().get(f"/api/v1/vendors/{vendor_row['id']}/reviews")
    assert public_reviews.status_code == 200
    assert public_reviews.json()["count"] == 1
    assert public_reviews.json()["average"] == 5.0

    # --- Dispute & admin resolution ----------------------------------------------------
    dispute = vendor.post(
        "/api/v1/disputes",
        json={
            "purchase_order_id": po_id,
            "category": "payment",
            "title": "Payment confirmation timing",
            "description": "Test dispute opened after completion to exercise admin resolution.",
        },
    )
    assert dispute.status_code == 201, dispute.text
    dispute_id = dispute.json()["id"]

    _make_admin()
    admin = make_client()
    login(admin, "admin@test.onvora.app")
    listed_disputes = admin.get("/api/v1/admin/disputes?status=open").json()
    assert any(item["id"] == dispute_id for item in listed_disputes["items"])
    resolved = admin.post(
        f"/api/v1/admin/disputes/{dispute_id}/resolve",
        json={"outcome": "resolved", "resolution": "Payment was confirmed; no further action needed."},
    )
    assert resolved.status_code == 200, resolved.text
    assert resolved.json()["status"] == "resolved"
    vendor_dispute = vendor.get(f"/api/v1/disputes/{dispute_id}").json()
    assert vendor_dispute["status"] == "resolved"

    # Buyer cannot resolve disputes
    assert buyer.post(
        f"/api/v1/admin/disputes/{dispute_id}/resolve",
        json={"outcome": "rejected", "resolution": "Not allowed"},
    ).status_code == 403

    # --- Admin monitoring, audit chain integrity and dashboards -----------------------
    overview = admin.get("/api/v1/admin/overview")
    assert overview.status_code == 200
    assert overview.json()["orders"]["total"] >= 1
    integrity = admin.get("/api/v1/admin/audit/integrity")
    assert integrity.status_code == 200
    assert integrity.json()["valid"] is True
    assert integrity.json()["checked"] > 10
    finance = admin.get("/api/v1/admin/finance").json()
    assert finance["totals"]["confirmed_payments"] == 11120.0
    events = admin.get("/api/v1/admin/audit?page_size=5").json()
    assert len(events["items"]) == 5

    buyer_dash = buyer.get("/api/v1/dashboard/buyer")
    assert buyer_dash.status_code == 200, buyer_dash.text
    buyer_analytics = buyer.get("/api/v1/analytics/buyer")
    assert buyer_analytics.status_code == 200
    vendor_dash = vendor.get("/api/v1/dashboard/vendor")
    assert vendor_dash.status_code == 200, vendor_dash.text
    vendor_analytics = vendor.get("/api/v1/analytics/vendor")
    assert vendor_analytics.status_code == 200
    # Verified review feeds into vendor reliability evidence only from real completed orders
    vendor_profile = vendor.get("/api/v1/vendors/me").json()
    assert vendor_profile["rating"]["count"] == 1
    assert vendor_profile["rating"]["average"] == 5.0

    # Notifications were generated for both sides
    assert len(buyer.get("/api/v1/notifications").json()["items"]) > 0
    assert len(vendor.get("/api/v1/notifications").json()["items"]) > 0
    unread = buyer.get("/api/v1/notifications?unread_only=true").json()
    if unread["items"]:
        note_id = unread["items"][0]["id"]
        assert buyer.post(f"/api/v1/notifications/{note_id}/read").status_code == 200
    assert buyer.post("/api/v1/notifications/read-all").status_code == 200
    assert org["id"] and po["po_number"].startswith("PO-")


def test_admin_only_endpoints_reject_regular_users_and_audit_tamper_detected(make_client, categories) -> None:
    cat_id = categories["office-furniture"]
    _make_admin()
    admin = make_client()
    login(admin, "admin@test.onvora.app")

    # Weight update creates a new version
    weights = {
        "category": 30,
        "specification": 20,
        "location": 15,
        "price": 15,
        "delivery": 5,
        "reliability": 15,
    }
    put = admin.put("/api/v1/admin/matching-weights", json={"weights": weights})
    assert put.status_code == 200, put.text
    first_version = put.json()["version"]
    assert first_version >= 1
    second = admin.put("/api/v1/admin/matching-weights", json={"weights": weights})
    assert second.status_code == 200, second.text
    assert second.json()["version"] == first_version + 1

    # Tampering with an audit record is detected by the chain verifier
    with SessionLocal() as db:
        from sqlalchemy import select

        from app.models.comms import AuditLog

        row = db.execute(select(AuditLog).order_by(AuditLog.seq.asc())).scalars().first()
        assert row is not None
        row.meta = {"tampered": True}
        db.commit()
    integrity = admin.get("/api/v1/admin/audit/integrity").json()
    assert integrity["valid"] is False
    assert integrity["first_invalid_seq"] == 1

    # Regular users cannot touch admin APIs
    buyer = make_client()
    register(buyer, "notadmin@test.onvora.app", account_type="buyer")
    onboard_buyer(buyer, [cat_id], name="Not Admin Buyer (Demo)")
    for path in ("/api/v1/admin/overview", "/api/v1/admin/users", "/api/v1/admin/audit", "/api/v1/admin/finance"):
        assert buyer.get(path).status_code == 403
    assert buyer.put("/api/v1/admin/matching-weights", json={"weights": weights}).status_code == 403


def test_request_lifecycle_guards_and_public_meta(make_client, categories) -> None:
    cat_id = categories["office-furniture"]
    buyer = make_client()
    register(buyer, "lifecycle@test.onvora.app", account_type="buyer")
    onboard_buyer(buyer, [cat_id], name="Lifecycle Buyer (Demo)")

    created = buyer.post("/api/v1/requests", json=request_payload(cat_id))
    assert created.status_code == 201
    req_id = created.json()["id"]
    # Cannot award or close a draft
    assert buyer.post(f"/api/v1/requests/{req_id}/award", json={"quotation_id": req_id}).status_code in {404, 409, 422}
    assert buyer.post(f"/api/v1/requests/{req_id}/publish", json={"confirmed": False}).status_code >= 400
    # Delete draft works
    assert buyer.delete(f"/api/v1/requests/{req_id}").status_code == 200
    assert buyer.get(f"/api/v1/requests/{req_id}").status_code == 404

    # Publish, close, then cancel
    req = buyer.post("/api/v1/requests", json=request_payload(cat_id)).json()
    assert buyer.post(f"/api/v1/requests/{req['id']}/publish", json={"confirmed": True}).status_code == 200
    closed = buyer.post(f"/api/v1/requests/{req['id']}/close")
    assert closed.status_code == 200
    assert closed.json()["status"] == "under_review"
    cancelled = buyer.post(f"/api/v1/requests/{req['id']}/cancel", json={"reason": "No longer required"})
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"

    # Public metadata works without authentication
    anon = make_client(origin=None)
    assert anon.get("/health").status_code == 200
    ready = anon.get("/health/ready")
    assert ready.status_code == 200
    cats = anon.get("/api/v1/meta/categories").json()
    assert cats["total"] >= 16
    states = anon.get("/api/v1/meta/states").json()
    assert any(item["code"] == "MH" for item in states["items"])
    landing = anon.get("/api/v1/meta/landing").json()
    assert "stats" in landing
    cfg = anon.get("/api/v1/meta/config").json()
    assert cfg["max_upload_bytes"] > 0
    # Datetime sanity: response deadline is parseable and in the future
    parsed = datetime.fromisoformat(request_payload(cat_id)["quotation_deadline"])
    assert parsed > datetime.now(UTC) - timedelta(minutes=1)
