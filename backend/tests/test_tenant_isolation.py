"""Tenant isolation across buyer organisations and vendors."""

from __future__ import annotations

from tests.helpers import (
    create_and_publish_request,
    onboard_buyer,
    onboard_vendor,
    quote_payload,
    register,
    submit_quote,
)


def _buyer(make_client, email: str, categories: dict[str, str], *, name: str):
    client = make_client()
    register(client, email, account_type="buyer", phone="9876500010")
    org = onboard_buyer(client, [categories["office-furniture"]], name=name)
    return client, org


def _vendor(make_client, email: str, categories: dict[str, str], *, name: str):
    client = make_client()
    register(client, email, account_type="vendor", phone="9876500011")
    vendor = onboard_vendor(client, [categories["office-furniture"]], name=name)
    return client, vendor


def test_buyer_orgs_cannot_read_or_act_on_each_others_data(make_client, categories) -> None:
    buyer_a, org_a = _buyer(make_client, "buyer-a@test.onvora.app", categories, name="Buyer A (Demo)")
    buyer_b, org_b = _buyer(make_client, "buyer-b@test.onvora.app", categories, name="Buyer B (Demo)")
    vendor_client, _vendor_row = _vendor(make_client, "vendor-iso@test.onvora.app", categories, name="Vendor Iso (Demo)")

    request_a = create_and_publish_request(buyer_a, categories["office-furniture"])
    quote = submit_quote(vendor_client, request_a["id"])

    # Other buyer sees nothing of A's request or quotation
    assert buyer_b.get(f"/api/v1/requests/{request_a['id']}").status_code == 404
    assert buyer_b.get(f"/api/v1/requests/{request_a['id']}/quotes").status_code == 404
    assert buyer_b.get(f"/api/v1/requests/{request_a['id']}/comparison").status_code == 404
    assert buyer_b.get(f"/api/v1/requests/{request_a['id']}/matches").status_code == 404
    assert buyer_b.get(f"/api/v1/quotations/{quote['id']}").status_code == 404
    assert buyer_b.get(f"/api/v1/quotations/{quote['id']}/negotiation").status_code == 404
    assert buyer_b.post(f"/api/v1/requests/{request_a['id']}/award", json={"quotation_id": quote["id"]}).status_code == 404
    assert buyer_b.patch(f"/api/v1/requests/{request_a['id']}", json={"title": "Hijacked"}).status_code == 404

    # Buyer B's list does not contain A's request
    listing = buyer_b.get("/api/v1/requests").json()
    assert all(item["id"] != request_a["id"] for item in listing["items"])

    # Listing derived records stays scoped as well
    assert buyer_b.get("/api/v1/orders").json()["total"] == 0
    assert buyer_b.get("/api/v1/notifications").json()["items"] == []

    # Owner still has full access
    assert buyer_a.get(f"/api/v1/requests/{request_a['id']}").status_code == 200
    assert buyer_a.get(f"/api/v1/quotations/{quote['id']}").status_code == 200

    # Sanity: organisations are distinct
    assert org_a["id"] != org_b["id"]


def test_vendors_are_isolated_from_each_others_quotes_and_private_requests(make_client, categories) -> None:
    buyer, _org = _buyer(make_client, "buyer-v@test.onvora.app", categories, name="Buyer V (Demo)")
    vendor_a, vendor_a_row = _vendor(make_client, "vendor-a@test.onvora.app", categories, name="Vendor A (Demo)")
    vendor_b, _vendor_b_row = _vendor(make_client, "vendor-b@test.onvora.app", categories, name="Vendor B (Demo)")

    public_req = create_and_publish_request(buyer, categories["office-furniture"], visibility="public")
    private_req = create_and_publish_request(buyer, categories["office-furniture"], visibility="private")

    # Both vendors can discover the public request, neither sees the private one
    opps_b = vendor_b.get("/api/v1/opportunities").json()
    assert any(item["id"] == public_req["id"] for item in opps_b["items"])
    assert all(item["id"] != private_req["id"] for item in opps_b["items"])
    assert vendor_b.get(f"/api/v1/opportunities/{private_req['id']}").status_code == 404
    assert vendor_b.post(f"/api/v1/opportunities/{private_req['id']}/quotes", json=quote_payload()).status_code == 404

    quote_a = submit_quote(vendor_a, public_req["id"])

    # Vendor B cannot read, revise, negotiate or withdraw vendor A's quotation
    assert vendor_b.get(f"/api/v1/quotations/{quote_a['id']}").status_code == 404
    assert vendor_b.get(f"/api/v1/quotations/{quote_a['id']}/versions").status_code == 404
    assert vendor_b.get(f"/api/v1/quotations/{quote_a['id']}/negotiation").status_code == 404
    assert vendor_b.post(f"/api/v1/quotations/{quote_a['id']}/revise", json=quote_payload(unit_price="1.00")).status_code == 404
    assert vendor_b.post(f"/api/v1/quotations/{quote_a['id']}/withdraw", json={"reason": "test"}).status_code == 404
    assert vendor_b.post(f"/api/v1/quotations/{quote_a['id']}/counter-offers", json={"proposed_subtotal": "100.00", "delivery_days": 5}).status_code == 404

    # Vendor B's own list of quotes does not include A's quote
    assert all(item["id"] != quote_a["id"] for item in vendor_b.get("/api/v1/quotations").json()["items"])

    # Vendor B cannot save/read the buyer's private data via org endpoints
    assert vendor_b.get("/api/v1/organisations/me").status_code == 403
    assert vendor_b.get("/api/v1/requests").status_code == 403

    # Vendor A still sees its own quote
    assert vendor_a.get(f"/api/v1/quotations/{quote_a['id']}").status_code == 200
    assert vendor_a_row["id"]


def test_unrelated_vendor_cannot_access_orders_or_disputes(make_client, categories) -> None:
    buyer, org = _buyer(make_client, "buyer-o@test.onvora.app", categories, name="Buyer O (Demo)")
    vendor_a, _ = _vendor(make_client, "vendor-oa@test.onvora.app", categories, name="Vendor OA (Demo)")
    vendor_b, _ = _vendor(make_client, "vendor-ob@test.onvora.app", categories, name="Vendor OB (Demo)")

    request = create_and_publish_request(buyer, categories["office-furniture"])
    quote = submit_quote(vendor_a, request["id"])
    award = buyer.post(f"/api/v1/requests/{request['id']}/award", json={"quotation_id": quote["id"]})
    assert award.status_code == 200, award.text
    po_id = award.json()["purchase_order"]["id"]

    # Vendor B cannot read the PO or act on it
    assert vendor_b.get(f"/api/v1/orders/{po_id}").status_code == 404
    assert vendor_b.post(f"/api/v1/orders/{po_id}/acknowledge").status_code == 404
    assert vendor_b.get("/api/v1/orders").json()["total"] == 0

    # Vendor A sees the order
    detail = vendor_a.get(f"/api/v1/orders/{po_id}")
    assert detail.status_code == 200
    assert detail.json()["my_party"] == "vendor"

    # A dispute raised by the buyer is visible only to that order's vendor and buyer
    dispute = buyer.post(
        "/api/v1/disputes",
        json={
            "purchase_order_id": po_id,
            "category": "delivery_delay",
            "title": "Test dispute",
            "description": "Testing tenant scoping of disputes.",
        },
    )
    assert dispute.status_code == 201, dispute.text
    dispute_id = dispute.json()["id"]
    assert vendor_a.get(f"/api/v1/disputes/{dispute_id}").status_code == 200
    assert vendor_b.get(f"/api/v1/disputes/{dispute_id}").status_code == 404
    assert vendor_b.get("/api/v1/disputes").json()["items"] == []
    assert org["id"]
