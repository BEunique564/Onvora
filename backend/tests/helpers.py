"""Shared API helpers for integration tests."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any

from fastapi.testclient import TestClient

PASSWORD = "StrongPass#2026"


def register(
    client: TestClient,
    email: str,
    *,
    account_type: str = "buyer",
    full_name: str = "Test User",
    phone: str = "9876500001",
) -> dict[str, Any]:
    response = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": PASSWORD,
            "full_name": full_name,
            "phone": phone,
            "account_type": account_type,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def login(client: TestClient, email: str, password: str = PASSWORD) -> dict[str, Any]:
    response = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return response.json()


def org_payload(category_ids: list[str], *, name: str = "Acme Buyer Pvt Ltd (Demo)", gstin: str | None = None) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "name": name,
        "legal_name": name,
        "org_type": "private_limited",
        "industry": "Manufacturing",
        "business_size": "small",
        "description": "Integration test buyer organisation",
        "address_line1": "1 Test Street",
        "city": "Mumbai",
        "district": "Mumbai City",
        "state": "Maharashtra",
        "pincode": "400001",
        "contact_name": "Test Buyer",
        "contact_email": "buyer@example.com",
        "contact_phone": "9876500001",
        "category_ids": category_ids,
    }
    if gstin:
        payload["gstin"] = gstin
    return payload


def onboard_buyer(client: TestClient, category_ids: list[str], *, name: str = "Acme Buyer Pvt Ltd (Demo)") -> dict[str, Any]:
    response = client.post("/api/v1/organisations", json=org_payload(category_ids, name=name))
    assert response.status_code == 201, response.text
    return response.json()


def vendor_payload(category_ids: list[str], *, name: str = "Test Vendor Co (Demo)", city: str = "Mumbai") -> dict[str, Any]:
    return {
        "legal_name": name,
        "display_name": name,
        "business_type": "manufacturer",
        "description": "Integration test vendor",
        "years_experience": 5,
        "address_line1": "2 Vendor Lane",
        "city": city,
        "district": city,
        "state": "Maharashtra",
        "pincode": "400001",
        "contact_name": "Test Vendor",
        "contact_email": "vendor@example.com",
        "contact_phone": "9876500002",
        "category_ids": category_ids,
        "primary_category_id": category_ids[0],
        "service_locations": [{"state": "Maharashtra", "city": city, "country": "IN"}],
    }


def onboard_vendor(client: TestClient, category_ids: list[str], *, name: str = "Test Vendor Co (Demo)") -> dict[str, Any]:
    response = client.post("/api/v1/vendors/onboard", json=vendor_payload(category_ids, name=name))
    assert response.status_code == 201, response.text
    return response.json()


def add_catalogue_item(client: TestClient, category_id: str, *, name: str = "Test Chair (Demo)") -> dict[str, Any]:
    response = client.post(
        "/api/v1/vendors/me/catalogue",
        json={
            "kind": "product",
            "category_id": category_id,
            "name": name,
            "description": "Mesh ergonomic chair with adjustable lumbar support",
            "unit": "units",
            "indicative_price": "1000.00",
            "specifications": {"back": "mesh", "lumbar": "adjustable", "warranty_months": 24},
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def request_payload(
    category_id: str,
    *,
    deadline_days: int = 7,
    visibility: str = "public",
    budget_min: str = "90000.00",
    budget_max: str = "120000.00",
) -> dict[str, Any]:
    return {
        "title": "Ergonomic office chairs (Test)",
        "request_type": "rfq",
        "procurement_kind": "product",
        "category_id": category_id,
        "description": "Supply ergonomic mesh chairs with adjustable lumbar support and 24 month warranty.",
        "quantity": "10",
        "unit": "units",
        "specs": [
            {"name": "Back material", "value": "mesh", "is_required": True},
            {"name": "Lumbar support", "value": "adjustable", "is_required": True},
        ],
        "budget_min": budget_min,
        "budget_max": budget_max,
        "budget_visibility": "range",
        "delivery_location_city": "Mumbai",
        "delivery_location_state": "Maharashtra",
        "delivery_location_pincode": "400001",
        "required_by_date": (date.today() + timedelta(days=30)).isoformat(),
        "delivery_days": 15,
        "warranty_required": "24 months",
        "installation_required": True,
        "quotation_deadline": (datetime.now(UTC) + timedelta(days=deadline_days)).isoformat(),
        "visibility": visibility,
        "bidding_mode": "open",
        "urgency": "standard",
    }


def create_and_publish_request(client: TestClient, category_id: str, **kwargs: Any) -> dict[str, Any]:
    created = client.post("/api/v1/requests", json=request_payload(category_id, **kwargs))
    assert created.status_code == 201, created.text
    req = created.json()
    published = client.post(f"/api/v1/requests/{req['id']}/publish", json={"confirmed": True})
    assert published.status_code == 200, published.text
    return published.json()


def quote_payload(*, unit_price: str = "1000.00", quantity: str = "10", **overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "items": [
            {
                "description": "Ergonomic mesh chair (Test)",
                "unit": "units",
                "quantity": quantity,
                "unit_price": unit_price,
            }
        ],
        "tax_rate": "18",
        "transport_amount": "500.00",
        "installation_amount": "0.00",
        "other_charges_amount": "0.00",
        "delivery_days": 12,
        "warranty_months": 24,
        "warranty_terms": "24 months warranty",
        "payment_terms": "50% advance, 50% on delivery",
        "technical_proposal": "Compliant offer for test.",
        "validity_until": (date.today() + timedelta(days=30)).isoformat(),
        "spec_compliance": [
            {"specification": "Back material", "status": "complies"},
            {"specification": "Lumbar support", "status": "complies"},
        ],
        "currency": "INR",
    }
    payload.update(overrides)
    return payload


def submit_quote(client: TestClient, request_id: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    response = client.post(f"/api/v1/opportunities/{request_id}/quotes", json=payload or quote_payload())
    assert response.status_code == 201, response.text
    return response.json()
