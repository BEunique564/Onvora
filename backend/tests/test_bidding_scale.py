"""Bidding intelligence, platform limits and rate limiter tests."""

from __future__ import annotations

import pytest

from app.core.config import get_settings
from app.core.errors import RateLimitedError
from app.core.rate_limit import SlidingWindowLimiter
from tests.helpers import (
    create_and_publish_request,
    onboard_buyer,
    onboard_vendor,
    quote_payload,
    register,
    submit_quote,
)


def _setup_buyer_vendors(make_client, cat_id: str) -> tuple:
    buyer = make_client()
    vendor1 = make_client()
    vendor2 = make_client()
    other_buyer = make_client()
    register(buyer, "bid-buyer@test.onvora.app", full_name="Bid Buyer", phone="9876500201")
    register(other_buyer, "other-buyer@test.onvora.app", full_name="Other Buyer", phone="9876500202")
    register(vendor1, "bid-vendor1@test.onvora.app", account_type="vendor", full_name="Vendor One", phone="9876500203")
    register(vendor2, "bid-vendor2@test.onvora.app", account_type="vendor", full_name="Vendor Two", phone="9876500204")
    onboard_buyer(buyer, [cat_id], name="Bid Buyer Pvt Ltd (Demo)")
    onboard_buyer(other_buyer, [cat_id], name="Other Buyer Pvt Ltd (Demo)")
    onboard_vendor(vendor1, [cat_id], name="Bid Vendor One (Demo)")
    onboard_vendor(vendor2, [cat_id], name="Bid Vendor Two (Demo)")
    return buyer, vendor1, vendor2, other_buyer


def test_bid_insights_are_derived_only_from_received_quotes(make_client, categories) -> None:
    cat_id = categories["office-furniture"]
    buyer, vendor1, vendor2, other_buyer = _setup_buyer_vendors(make_client, cat_id)
    request = create_and_publish_request(
        buyer, cat_id, budget_min="10000.00", budget_max="12000.00"
    )
    request_id = request["id"]

    # Before bids: explicit no-bid guidance.
    empty = buyer.get(f"/api/v1/requests/{request_id}/bid-insights")
    assert empty.status_code == 200, empty.text
    empty_data = empty.json()
    assert empty_data["active_count"] == 0
    assert empty_data["lowest_total"] is None
    assert empty_data["recommended_action"]["code"] == "invite_vendors"
    assert any(s["code"] == "no_bids_yet" for s in empty_data["signals"])

    # Two vendors submit different bids on the same request.
    q1 = submit_quote(vendor1, request_id, quote_payload(unit_price="1000.00", quantity="10"))
    q2 = submit_quote(vendor2, request_id, quote_payload(unit_price="1100.00", quantity="10"))
    low = min(q1["total_amount"], q2["total_amount"])
    high = max(q1["total_amount"], q2["total_amount"])

    insights = buyer.get(f"/api/v1/requests/{request_id}/bid-insights")
    assert insights.status_code == 200, insights.text
    data = insights.json()
    assert data["active_count"] == 2
    assert data["lowest_total"] == pytest.approx(low)
    assert data["highest_total"] == pytest.approx(high)
    assert data["average_total"] == pytest.approx((low + high) / 2, abs=0.01)
    assert data["spread_amount"] == pytest.approx(high - low, abs=0.01)
    assert data["negotiation_room"] == pytest.approx((low + high) / 2 - low, abs=0.01)
    assert data["target_total"] == pytest.approx(low)
    assert data["target_basis"] == "lowest_received_bid"
    assert data["budget_reference"] == 12000.0
    assert data["lowest_within_budget"] is False
    assert data["recommended_action"]["code"] == "negotiate_with_insights"
    codes = {s["code"] for s in data["signals"]}
    assert {"negotiation_room", "above_budget"} <= codes
    assert "not a market price estimate" in data["disclaimer"]

    # Tenant isolation: another buyer cannot read this request's insights.
    assert other_buyer.get(f"/api/v1/requests/{request_id}/bid-insights").status_code == 404
    # Vendors cannot call the buyer insights endpoint.
    assert vendor1.get(f"/api/v1/requests/{request_id}/bid-insights").status_code == 403


def test_single_bid_and_counter_offer_signals(make_client, categories) -> None:
    cat_id = categories["office-furniture"]
    buyer, vendor1, _vendor2, _other = _setup_buyer_vendors(make_client, cat_id)
    request = create_and_publish_request(buyer, cat_id)
    request_id = request["id"]
    quote = submit_quote(vendor1, request_id, quote_payload(unit_price="1000.00", quantity="10"))

    # Buyer sends a counter-offer; the insight should surface that it is awaiting response.
    counter = buyer.post(
        f"/api/v1/quotations/{quote['id']}/counter-offers",
        json={"proposed_subtotal": "9500.00", "delivery_days": 12, "message": "Can you match this?"},
    )
    assert counter.status_code in {200, 201}, counter.text

    data = buyer.get(f"/api/v1/requests/{request_id}/bid-insights").json()
    assert data["active_count"] == 1
    assert data["open_counter_offers"] == 1
    codes = {s["code"] for s in data["signals"]}
    assert "single_bid" in codes and "counter_offers_pending" in codes
    assert data["recommended_action"]["code"] == "review_single_bid"
    assert data["messages_count"] >= 1


def test_json_body_limit_rejects_oversized_payloads(make_client, monkeypatch) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "max_json_body_bytes", 128)
    client = make_client()
    response = client.post(
        "/api/v1/auth/login",
        content=b'{"email":"a@b.co","password":"' + b"x" * 200 + b'"}',
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "PAYLOAD_TOO_LARGE"


def test_memory_rate_limiter_blocks_and_reports_retry(monkeypatch) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "rate_limit_enabled", True)
    monkeypatch.setattr(settings, "redis_url", None)
    rl = SlidingWindowLimiter()
    rl.check("unit:key", limit=2, window_seconds=60)
    rl.check("unit:key", limit=2, window_seconds=60)
    with pytest.raises(RateLimitedError) as exc:
        rl.check("unit:key", limit=2, window_seconds=60)
    assert exc.value.details["retry_after_seconds"] >= 1
    # Keys are isolated.
    rl.check("unit:other", limit=1, window_seconds=60)
    rl.reset()
    rl.check("unit:key", limit=1, window_seconds=60)
