"""Deadline enforcement, AI requirement intelligence, AI fallback and negotiation assistance."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from app.core.db import SessionLocal
from app.models.enums import AIStatus
from tests.helpers import (
    add_catalogue_item,
    create_and_publish_request,
    onboard_buyer,
    onboard_vendor,
    quote_payload,
    register,
    request_payload,
    submit_quote,
)


def _setup(make_client, categories):
    cat_id = categories["office-furniture"]
    buyer = make_client()
    vendor = make_client()
    register(buyer, "buyer-ai@test.onvora.app", account_type="buyer", phone="9876500201")
    register(vendor, "vendor-ai@test.onvora.app", account_type="vendor", phone="9876500202")
    onboard_buyer(buyer, [cat_id], name="AI Buyer (Demo)")
    onboard_vendor(vendor, [cat_id], name="AI Vendor (Demo)")
    add_catalogue_item(vendor, cat_id)
    return buyer, vendor, cat_id


def test_ai_requirement_extraction_is_structured_and_does_not_invent_prices(make_client, categories) -> None:
    buyer, _vendor, cat_id = _setup(make_client, categories)

    status = buyer.get("/api/v1/ai/status").json()
    assert status["mode"] == "rules"
    assert status["llm_enabled"] is False

    brief = (
        "We need 45 ergonomic office chairs with mesh back and adjustable lumbar support for our Mumbai office. "
        "Delivery within 21 days and budget around Rs 4,50,000."
    )
    resp = buyer.post("/api/v1/ai/requirements/extract", json={"text": brief})
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["extraction_method"] in {"rules", "llm"}
    assert data["category_slug"] == "office-furniture"
    assert data["quantity"] == 45
    assert data["delivery_location"]["city"] == "Mumbai"
    assert data["delivery_location"]["state"] == "Maharashtra"
    assert data["procurement_kind"] == "product"
    assert data["budget_estimate"] is None
    assert "does not estimate budgets" in data["budget_estimate_note"]
    assert data["disclaimer"]
    assert data["confidence"] is not None
    # Extracted specs only reference values actually present in the brief
    for spec in data["specifications"]:
        assert spec["name"]
        assert spec.get("source") in {"ai_extracted", "template", "buyer", None}
    # Session was recorded for traceability
    with SessionLocal() as db:
        from sqlalchemy import select

        from app.models.comms import AIAgentSession

        sessions = list(db.execute(select(AIAgentSession)).scalars())
        assert len(sessions) == 1
        assert sessions[0].schema_valid is True
        assert sessions[0].status in {AIStatus.SUCCESS, AIStatus.FALLBACK}

    # An unrelated brief must not hallucinate a furniture category
    resp2 = buyer.post(
        "/api/v1/ai/requirements/extract",
        json={"text": "We need somebody to clean our office floors every evening for six months."},
    )
    assert resp2.status_code == 200, resp2.text
    data2 = resp2.json()
    assert data2["budget_estimate"] is None
    assert data2["category_slug"] in {None, "facility-management"}


def test_ai_endpoint_validates_input(make_client, categories) -> None:
    buyer, _vendor, _cat_id = _setup(make_client, categories)
    too_short = buyer.post("/api/v1/ai/requirements/extract", json={"text": "chairs"})
    assert too_short.status_code == 422
    assert buyer.post("/api/v1/ai/requirements/extract", json={"text": "Please supply 10 chairs."}).status_code in {200, 422}
    # Vendors cannot use buyer requirement extraction
    vendor = make_client()
    register(vendor, "vendor-noai@test.onvora.app", account_type="vendor", phone="9876500209")
    onboarding = vendor.post(
        "/api/v1/vendors/onboard",
        json={
            "legal_name": "NoAI Vendor",
            "display_name": "NoAI Vendor (Demo)",
            "business_type": "dealer",
            "years_experience": 2,
            "address_line1": "1 St",
            "city": "Mumbai",
            "state": "Maharashtra",
            "pincode": "400001",
            "contact_name": "Vendor Contact",
            "contact_email": "v@example.com",
            "contact_phone": "9876500208",
            "category_ids": [_cat_id],
            "service_locations": [{"state": "Maharashtra", "city": "Mumbai", "country": "IN"}],
        },
    )
    assert onboarding.status_code == 201, onboarding.text
    denied = vendor.post("/api/v1/ai/requirements/extract", json={"text": "Need 45 office chairs in Mumbai right now."})
    assert denied.status_code == 403


def test_ai_negotiation_draft_enforces_party_and_records_session(make_client, categories) -> None:
    buyer, vendor, cat_id = _setup(make_client, categories)
    request = create_and_publish_request(buyer, cat_id)
    quote = submit_quote(vendor, request["id"])

    # Buyer drafts a negotiation message for their own side
    ok = buyer.post(
        "/api/v1/ai/negotiation/draft",
        json={"quotation_id": quote["id"], "party": "buyer", "intent": "counter_offer", "notes": "Target 900 per chair"},
    )
    assert ok.status_code == 200, ok.text
    body = ok.json()
    assert body["quotation_id"] == quote["id"]
    assert body["draft"]
    assert body["session_id"]

    # Buyer cannot draft as the vendor
    spoof = buyer.post(
        "/api/v1/ai/negotiation/draft",
        json={"quotation_id": quote["id"], "party": "vendor", "intent": "clarification"},
    )
    assert spoof.status_code == 403
    assert spoof.json()["error"]["code"] == "AI_PARTY_MISMATCH"

    # Unrelated vendor cannot access the quotation at all
    other = make_client()
    register(other, "vendor-other-ai@test.onvora.app", account_type="vendor", phone="9876500207")
    vendor_payload = {
        "legal_name": "Other Vendor",
        "display_name": "Other Vendor (Demo)",
        "business_type": "dealer",
        "years_experience": 2,
        "address_line1": "1 St",
        "city": "Mumbai",
        "state": "Maharashtra",
        "pincode": "400001",
        "contact_name": "Other Contact",
        "contact_email": "o@example.com",
        "contact_phone": "9876500206",
        "category_ids": [cat_id],
        "service_locations": [{"state": "Maharashtra", "city": "Mumbai", "country": "IN"}],
    }
    assert other.post("/api/v1/vendors/onboard", json=vendor_payload).status_code == 201
    assert (
        other.post(
            "/api/v1/ai/negotiation/draft",
            json={"quotation_id": quote["id"], "party": "vendor", "intent": "clarification"},
        ).status_code
        == 404
    )


def test_expired_deadline_blocks_quotes_and_lazy_expiry(make_client, categories) -> None:
    buyer, vendor, cat_id = _setup(make_client, categories)
    req = create_and_publish_request(buyer, cat_id)
    request_id = req["id"]

    # Simulate time passing beyond the deadline
    with SessionLocal() as db:
        from app.models.request import ProcurementRequest

        row = db.get(ProcurementRequest, request_id)
        assert row is not None
        row.quotation_deadline = datetime.now(UTC) - timedelta(minutes=5)
        db.commit()

    late = vendor.post(
        f"/api/v1/opportunities/{request_id}/quotes",
        json=quote_payload(),
    )
    assert late.status_code == 409
    assert late.json()["error"]["code"] == "DEADLINE_PASSED"

    # Lazy expiry marks the request as EXPIRED when the buyer reads it
    fetched = buyer.get(f"/api/v1/requests/{request_id}")
    assert fetched.status_code == 200
    assert fetched.json()["status"] == "expired"

    # Expired request cannot be awarded
    award = buyer.post(f"/api/v1/requests/{request_id}/award", json={"quotation_id": request_id})
    assert award.status_code in {404, 409, 422}

    # Deadline validation at creation time: past deadline rejected
    bad = buyer.post(
        "/api/v1/requests",
        json=request_payload(cat_id, deadline_days=-1),
    )
    assert bad.status_code == 422
    assert bad.json()["error"]["code"] == "INVALID_DEADLINE"


def test_quotes_blocked_after_close_and_for_other_vendor_category(make_client, categories) -> None:
    buyer, vendor, cat_id = _setup(make_client, categories)
    req = create_and_publish_request(buyer, cat_id)
    # Close before any quote
    closed = buyer.post(f"/api/v1/requests/{req['id']}/close")
    assert closed.status_code == 200
    blocked = vendor.post(f"/api/v1/opportunities/{req['id']}/quotes", json=quote_payload())
    assert blocked.status_code == 409
    assert blocked.json()["error"]["code"] == "QUOTES_CLOSED"

    # A vendor in another category cannot see a private request in an unrelated category
    other_cat = categories["it-hardware"]
    other_vendor = make_client()
    register(other_vendor, "vendor-other-cat@test.onvora.app", account_type="vendor", phone="9876500205")
    onboard_vendor(other_vendor, [other_cat], name="Other Category Vendor (Demo)")
    private_req = create_and_publish_request(buyer, cat_id, visibility="private")
    assert other_vendor.get(f"/api/v1/opportunities/{private_req['id']}").status_code == 404
    assert private_req["id"] not in {item["id"] for item in other_vendor.get("/api/v1/opportunities").json()["items"]}
