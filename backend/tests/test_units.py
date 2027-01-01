"""Pure unit tests for money math, validators, references and AI guardrails."""

from __future__ import annotations

from decimal import Decimal

import pytest
from pydantic import ValidationError as PydanticValidationError

from app.core.errors import ValidationError
from app.core.money import compute_totals, money, verify_client_totals
from app.core.refs import generate_reference
from app.core.validators import (
    is_valid_gstin,
    is_valid_pan,
    is_valid_pincode,
    normalize_gstin,
    normalize_pan,
    normalize_phone,
    normalize_state,
)
from app.services import ai
from app.services.ai import LLMExtraction


def test_money_rounds_half_up() -> None:
    assert money("10.005") == Decimal("10.01")
    assert money("10.004") == Decimal("10.00")
    assert money(0) == Decimal("0.00")


def test_compute_totals_uses_server_math() -> None:
    result = compute_totals(
        [
            {"description": "Chairs", "unit": "units", "quantity": "10", "unit_price": "950.005"},
            {"description": "Install", "unit": "lot", "quantity": 1, "unit_price": "250.50"},
        ],
        tax_rate="18",
        transport_amount="500",
        installation_amount="0",
        other_charges_amount="0",
    )
    # unit_price 950.005 rounds to 950.01 -> 9500.10 + 250.50 = 9750.60
    assert result["items_subtotal"] == Decimal("9750.60")
    assert result["subtotal"] == Decimal("9750.60")
    assert result["tax_amount"] == Decimal("1755.11")  # 9750.60 * 0.18 = 1755.108
    assert result["total_amount"] == Decimal("12005.71")


def test_compute_totals_rejects_negative_and_empty() -> None:
    with pytest.raises(ValidationError):
        compute_totals([], "18")
    with pytest.raises(ValidationError):
        compute_totals([{"description": "X", "quantity": "1", "unit_price": "-1"}], "18")
    with pytest.raises(ValidationError):
        compute_totals([{"description": "X", "quantity": "0", "unit_price": "10"}], "18")
    with pytest.raises(ValidationError):
        compute_totals([{"description": "X", "quantity": "1", "unit_price": "10"}], "51")


def test_verify_client_totals_flags_mismatch() -> None:
    computed = compute_totals(
        [{"description": "Chair", "unit": "units", "quantity": "2", "unit_price": "100"}], "18"
    )
    # Matching totals pass
    verify_client_totals(
        computed,
        {"subtotal": "200.00", "tax_amount": "36.00", "total_amount": "236.00"},
    )
    # Missing totals are allowed (normal case)
    verify_client_totals(computed, {"subtotal": None, "tax_amount": None, "total_amount": None})
    with pytest.raises(ValidationError) as exc:
        verify_client_totals(computed, {"total_amount": "1.00"})
    assert exc.value.code == "QUOTE_TOTAL_MISMATCH"


def test_indian_business_validators() -> None:
    assert is_valid_gstin("27AAPFU0939F1ZV")
    assert normalize_gstin("27aapfu0939f1zv") == "27AAPFU0939F1ZV"
    assert not is_valid_gstin("27AAPFU0939F1ZZ")
    assert not is_valid_gstin("00AAPFU0939F1ZV")
    assert is_valid_pan("AAPFU0939F")
    assert normalize_pan("aapfu0939f") == "AAPFU0939F"
    assert not is_valid_pan("INVALID")
    assert is_valid_pincode("400001")
    assert not is_valid_pincode("012345")
    assert normalize_state("maharashtra") == ("Maharashtra", "MH")
    assert normalize_state("Delhi") == ("Delhi", "DL")
    assert normalize_state("Not A State") is None
    assert normalize_phone("+91 98765 43210").endswith("9876543210")


def test_references_are_prefixed_and_unambiguous() -> None:
    ref = generate_reference("RFQ", 10)
    prefix, token = ref.split("-")
    assert prefix == "RFQ"
    assert len(token) == 10
    assert set(token) <= set("ABCDEFGHJKLMNPQRSTUVWXYZ23456789")
    assert generate_reference("PO", 8) != generate_reference("PO", 8)


def test_ai_json_extraction_strips_code_fences() -> None:
    parsed = ai._extract_json_object('```json\n{"title": "Chairs", "quantity": 5}\n```')
    assert parsed == {"title": "Chairs", "quantity": 5}
    assert ai._extract_json_object('{"a": 1} trailing text') == {"a": 1}
    with pytest.raises(ValueError):
        ai._extract_json_object("not json at all")


def test_ai_grounding_helpers_only_allow_known_numbers() -> None:
    allowed = {Decimal("45"), Decimal("500000"), Decimal("18")}
    assert ai._numbers_grounded("Supply 45 chairs within a budget of 500000", allowed)
    assert not ai._numbers_grounded("Supply 45 chairs at an estimated 12345 each", allowed)
    assert ai._value_supported("mesh", "Need mesh back chairs with lumbar support")
    assert not ai._value_supported("carbon fibre", "Need mesh back chairs with lumbar support")


def test_ai_output_schema_rejects_invented_or_out_of_range_fields() -> None:
    parsed = LLMExtraction.model_validate(
        {
            "title": "Office chairs",
            "request_type": "rfq",
            "procurement_kind": "product",
            "category_slug": "office-furniture",
            "quantity": 45,
            "unit": "units",
            "delivery_city": "Mumbai",
            "delivery_state": "Maharashtra",
            "delivery_days": 14,
            "budget_min": 400000,
            "budget_max": 500000,
            "specifications": [{"name": "Back", "value": "mesh"}],
            "confidence": 0.8,
        }
    )
    assert parsed.quantity == 45
    assert not hasattr(parsed, "budget_estimate")
    with pytest.raises(PydanticValidationError):
        LLMExtraction.model_validate({"title": "X", "confidence": 5})
