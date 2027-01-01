"""Decimal-safe monetary calculations.

All monetary values are stored as NUMERIC(14, 2) and computed server-side with
``decimal.Decimal`` using banker-safe ROUND_HALF_UP to two places. Client totals
are never trusted; if a client supplies totals they are verified against the
server calculation before anything is persisted.
"""

from __future__ import annotations

from collections.abc import Iterable
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any

from app.core.errors import ValidationError

TWOPLACES = Decimal("0.01")
THREEPLACES = Decimal("0.001")
ZERO = Decimal("0.00")


def to_decimal(value: Any, *, field: str = "value") -> Decimal:
    if isinstance(value, Decimal):
        return value
    if value is None or value == "":
        raise ValidationError(f"{field} is required")
    try:
        result = Decimal(str(value))
    except (InvalidOperation, ValueError) as exc:
        raise ValidationError(f"{field} must be a valid number") from exc
    if not result.is_finite():
        raise ValidationError(f"{field} must be a finite number")
    return result


def money(value: Any, *, field: str = "amount") -> Decimal:
    return to_decimal(value, field=field).quantize(TWOPLACES, rounding=ROUND_HALF_UP)


def quantity(value: Any, *, field: str = "quantity") -> Decimal:
    q = to_decimal(value, field=field)
    if q <= 0:
        raise ValidationError(f"{field} must be greater than zero")
    return q.quantize(THREEPLACES, rounding=ROUND_HALF_UP)


def line_amount(qty: Any, unit_price: Any) -> Decimal:
    return (to_decimal(qty) * to_decimal(unit_price)).quantize(TWOPLACES, rounding=ROUND_HALF_UP)


def compute_totals(
    items: Iterable[dict[str, Any]],
    tax_rate: Any,
    transport_amount: Any = 0,
    installation_amount: Any = 0,
    other_charges_amount: Any = 0,
    adjustment: Any = 0,
) -> dict[str, Any]:
    """Compute quotation totals from line items, negotiated adjustment and charges.

    items_subtotal  = sum(quantity * unit_price)
    taxable subtotal = items_subtotal + negotiated adjustment (must stay >= 0)
    tax_amount       = round(taxable subtotal * tax_rate / 100, 2)
    total            = taxable subtotal + tax_amount + transport + installation + other charges
    """
    normalized_items: list[dict[str, Any]] = []
    subtotal = ZERO
    for index, item in enumerate(items):
        qty = quantity(item.get("quantity"), field=f"items[{index}].quantity")
        unit_price = money(item.get("unit_price"), field=f"items[{index}].unit_price")
        if unit_price < 0:
            raise ValidationError(f"items[{index}].unit_price cannot be negative")
        amount = (qty * unit_price).quantize(TWOPLACES, rounding=ROUND_HALF_UP)
        subtotal += amount
        normalized_items.append(
            {
                "description": str(item.get("description") or "").strip(),
                "unit": str(item.get("unit") or "unit").strip(),
                "quantity": qty,
                "unit_price": unit_price,
                "amount": amount,
            }
        )
    if not normalized_items:
        raise ValidationError("At least one line item is required")

    rate = to_decimal(tax_rate, field="tax_rate")
    if rate < 0 or rate > 50:
        raise ValidationError("tax_rate must be between 0 and 50 percent")

    transport = money(transport_amount, field="transport_amount")
    installation = money(installation_amount, field="installation_amount")
    other = money(other_charges_amount, field="other_charges_amount")
    for name, value in (
        ("transport_amount", transport),
        ("installation_amount", installation),
        ("other_charges_amount", other),
    ):
        if value < 0:
            raise ValidationError(f"{name} cannot be negative")

    items_subtotal: Decimal = subtotal.quantize(TWOPLACES, rounding=ROUND_HALF_UP)
    adj = money(adjustment, field="adjustment")
    taxable = (items_subtotal + adj).quantize(TWOPLACES, rounding=ROUND_HALF_UP)
    if taxable < 0:
        raise ValidationError("Negotiated adjustment cannot reduce the taxable value below zero")
    tax_amount = (taxable * rate / Decimal("100")).quantize(TWOPLACES, rounding=ROUND_HALF_UP)
    total_amount = (taxable + tax_amount + transport + installation + other).quantize(TWOPLACES, rounding=ROUND_HALF_UP)
    return {
        "items": normalized_items,
        "items_subtotal": items_subtotal,
        "negotiated_adjustment": adj,
        "subtotal": taxable,
        "tax_rate": rate.quantize(TWOPLACES, rounding=ROUND_HALF_UP),
        "tax_amount": tax_amount,
        "transport_amount": transport,
        "installation_amount": installation,
        "other_charges_amount": other,
        "total_amount": total_amount,
    }


def verify_client_totals(computed: dict[str, Any], claimed: dict[str, Any]) -> None:
    """Reject requests whose client-supplied totals do not match server math."""
    for field in ("subtotal", "tax_amount", "total_amount"):
        if claimed.get(field) is None:
            continue
        expected = computed[field]
        supplied = money(claimed[field], field=field)
        if supplied != expected:
            raise ValidationError(
                f"Client-supplied {field} does not match server-calculated total",
                code="QUOTE_TOTAL_MISMATCH",
                details={
                    "field": field,
                    "supplied": str(supplied),
                    "expected": str(expected),
                },
            )
