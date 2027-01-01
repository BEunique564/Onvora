"""Request, quotation, negotiation, award and admin input schemas."""

from __future__ import annotations

from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

from app.core.validators import (
    is_valid_pincode,
    normalize_state,
)


def _ensure_aware_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


# --------------------------------------------------------------------------- requests
class SpecIn(BaseModel):
    name: str = Field(min_length=1, max_length=140)
    value: str | None = Field(default=None, max_length=2000)
    unit: str | None = Field(default=None, max_length=32)
    is_required: bool = False
    source: Literal["buyer", "ai_extracted", "ai_suggested", "template"] = "buyer"


class RequestBase(BaseModel):
    title: str | None = Field(default=None, min_length=4, max_length=200)
    request_type: Literal["rfq", "rfp"] = "rfq"
    procurement_kind: Literal["product", "service"] = "product"
    category_id: UUID | None = None
    description: str | None = Field(default=None, min_length=10, max_length=8000)
    original_brief: str | None = Field(default=None, max_length=8000)
    quantity: Decimal | None = Field(default=None, gt=0, le=Decimal("1000000000"))
    unit: str | None = Field(default=None, min_length=1, max_length=40)
    specs: list[SpecIn] | None = Field(default=None, max_length=40)
    quality_standards: str | None = Field(default=None, max_length=3000)
    budget_min: Decimal | None = Field(default=None, ge=0, le=Decimal("1000000000000"))
    budget_max: Decimal | None = Field(default=None, ge=0, le=Decimal("1000000000000"))
    currency: str = Field(default="INR", min_length=3, max_length=3)
    budget_visibility: Literal["hidden", "range", "exact"] = "hidden"
    delivery_location_city: str | None = Field(default=None, min_length=2, max_length=100)
    delivery_location_state: str | None = Field(default=None, min_length=2, max_length=100)
    delivery_location_pincode: str | None = Field(default=None, max_length=12)
    required_by_date: date | None = None
    delivery_days: int | None = Field(default=None, ge=1, le=3650)
    warranty_required: str | None = Field(default=None, max_length=1500)
    installation_required: bool = False
    installation_notes: str | None = Field(default=None, max_length=2000)
    payment_terms: str | None = Field(default=None, max_length=1500)
    quotation_deadline: datetime | None = None
    visibility: Literal["public", "private", "category"] = "public"
    bidding_mode: Literal["open", "sealed"] = "sealed"
    urgency: Literal["standard", "urgent"] = "standard"
    recurring: bool = False
    recurrence_rule: str | None = Field(default=None, max_length=120)

    @field_validator("currency")
    @classmethod
    def _currency(cls, value: str) -> str:
        return value.strip().upper()

    @field_validator("quotation_deadline")
    @classmethod
    def _deadline(cls, value: datetime | None) -> datetime | None:
        return _ensure_aware_utc(value) if value else value

    @field_validator("delivery_location_state")
    @classmethod
    def _state(cls, value: str | None) -> str | None:
        if value is None:
            return None
        normalized = normalize_state(value)
        if not normalized:
            raise ValueError("Select a valid Indian state or union territory")
        return normalized[0]

    @model_validator(mode="after")
    def _validate(self):
        if self.budget_min is not None and self.budget_max is not None and self.budget_min > self.budget_max:
            raise ValueError("budget_min cannot be greater than budget_max")
        if self.budget_visibility in {"range", "exact"} and self.budget_max is None and self.budget_min is None:
            raise ValueError("Provide a budget range or set budget visibility to hidden")
        if (
            self.delivery_location_pincode
            and self.delivery_location_state
            and not is_valid_pincode(self.delivery_location_pincode, "IN")
        ):
            raise ValueError("Enter a valid 6-digit Indian PIN code")
        return self


class RequestCreate(RequestBase):
    title: str = Field(min_length=4, max_length=200)
    category_id: UUID
    description: str = Field(min_length=10, max_length=8000)
    quantity: Decimal = Field(gt=0, le=Decimal("1000000000"))
    unit: str = Field(min_length=1, max_length=40)
    delivery_location_city: str = Field(min_length=2, max_length=100)
    delivery_location_state: str = Field(min_length=2, max_length=100)
    quotation_deadline: datetime
    ai_assisted: bool = False
    ai_interpretation: dict | None = None
    ai_session_id: UUID | None = None


class RequestUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=4, max_length=200)
    request_type: Literal["rfq", "rfp"] | None = None
    procurement_kind: Literal["product", "service"] | None = None
    category_id: UUID | None = None
    description: str | None = Field(default=None, min_length=10, max_length=8000)
    quantity: Decimal | None = Field(default=None, gt=0, le=Decimal("1000000000"))
    unit: str | None = Field(default=None, min_length=1, max_length=40)
    specs: list[SpecIn] | None = Field(default=None, max_length=40)
    quality_standards: str | None = Field(default=None, max_length=3000)
    budget_min: Decimal | None = Field(default=None, ge=0, le=Decimal("1000000000000"))
    budget_max: Decimal | None = Field(default=None, ge=0, le=Decimal("1000000000000"))
    budget_visibility: Literal["hidden", "range", "exact"] | None = None
    delivery_location_city: str | None = Field(default=None, min_length=2, max_length=100)
    delivery_location_state: str | None = Field(default=None, min_length=2, max_length=100)
    delivery_location_pincode: str | None = Field(default=None, max_length=12)
    required_by_date: date | None = None
    delivery_days: int | None = Field(default=None, ge=1, le=3650)
    warranty_required: str | None = Field(default=None, max_length=1500)
    installation_required: bool | None = None
    installation_notes: str | None = Field(default=None, max_length=2000)
    payment_terms: str | None = Field(default=None, max_length=1500)
    quotation_deadline: datetime | None = None
    visibility: Literal["public", "private", "category"] | None = None
    bidding_mode: Literal["open", "sealed"] | None = None
    urgency: Literal["standard", "urgent"] | None = None
    recurring: bool | None = None
    recurrence_rule: str | None = Field(default=None, max_length=120)

    @field_validator("quotation_deadline")
    @classmethod
    def _deadline(cls, value: datetime | None) -> datetime | None:
        return _ensure_aware_utc(value) if value else value

    @field_validator("delivery_location_state")
    @classmethod
    def _state(cls, value: str | None) -> str | None:
        if value is None:
            return None
        normalized = normalize_state(value)
        if not normalized:
            raise ValueError("Select a valid Indian state or union territory")
        return normalized[0]

    @field_validator("delivery_location_pincode")
    @classmethod
    def _pincode(cls, value: str | None) -> str | None:
        if value and not is_valid_pincode(value, "IN"):
            raise ValueError("Enter a valid 6-digit Indian PIN code")
        return value


class PublishIn(BaseModel):
    confirmed: bool = False


class CancelIn(BaseModel):
    reason: str = Field(min_length=3, max_length=600)


class RequestInviteIn(BaseModel):
    vendor_ids: list[UUID] = Field(min_length=1, max_length=50)
    message: str | None = Field(default=None, max_length=1000)


# --------------------------------------------------------------------------- quotations
class QuotationItemIn(BaseModel):
    description: str = Field(min_length=1, max_length=300)
    unit: str = Field(default="unit", min_length=1, max_length=32)
    quantity: Decimal = Field(gt=0, le=Decimal("1000000000"))
    unit_price: Decimal = Field(ge=0, le=Decimal("1000000000000"))


class ComplianceIn(BaseModel):
    specification: str = Field(min_length=1, max_length=140)
    status: Literal["complies", "partial", "does_not_comply", "not_applicable"]
    note: str | None = Field(default=None, max_length=500)


class QuotationCreate(BaseModel):
    items: list[QuotationItemIn] = Field(min_length=1, max_length=30)
    tax_rate: Decimal = Field(ge=0, le=50)
    transport_amount: Decimal = Field(default=Decimal("0"), ge=0)
    installation_amount: Decimal = Field(default=Decimal("0"), ge=0)
    other_charges_amount: Decimal = Field(default=Decimal("0"), ge=0)
    other_charges_description: str | None = Field(default=None, max_length=240)
    delivery_days: int = Field(ge=1, le=3650)
    warranty_months: int | None = Field(default=None, ge=0, le=600)
    warranty_terms: str | None = Field(default=None, max_length=1500)
    payment_terms: str | None = Field(default=None, max_length=1500)
    technical_proposal: str | None = Field(default=None, max_length=6000)
    exclusions: str | None = Field(default=None, max_length=2000)
    assumptions: str | None = Field(default=None, max_length=2000)
    additional_conditions: str | None = Field(default=None, max_length=2000)
    validity_until: date
    spec_compliance: list[ComplianceIn] = Field(default_factory=list, max_length=80)
    currency: str = Field(default="INR", min_length=3, max_length=3)
    # Optional client-side computed totals: validated against server math if supplied.
    subtotal: Decimal | None = None
    tax_amount: Decimal | None = None
    total_amount: Decimal | None = None

    @field_validator("currency")
    @classmethod
    def _currency(cls, value: str) -> str:
        return value.strip().upper()

    @field_validator("validity_until")
    @classmethod
    def _validity(cls, value: date) -> date:
        if value < datetime.now(UTC).date():
            raise ValueError("Quotation validity date cannot be in the past")
        return value


class QuotationRevise(QuotationCreate):
    change_summary: str | None = Field(default=None, max_length=400)


class WithdrawIn(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


# --------------------------------------------------------------------------- negotiation
class MessageCreate(BaseModel):
    body: str = Field(min_length=1, max_length=4000)
    kind: Literal["message", "clarification", "response"] = "message"
    attachment_ids: list[UUID] = Field(default_factory=list, max_length=3)
    ai_drafted: bool = False


class CounterOfferCreate(BaseModel):
    proposed_subtotal: Decimal = Field(ge=0, le=Decimal("1000000000000"))
    delivery_days: int = Field(ge=1, le=3650)
    warranty_months: int | None = Field(default=None, ge=0, le=600)
    payment_terms: str | None = Field(default=None, max_length=1500)
    message: str | None = Field(default=None, max_length=2000)


class CounterOfferDeclineIn(BaseModel):
    message: str | None = Field(default=None, max_length=1000)


# --------------------------------------------------------------------------- awards & fulfilment
class AwardIn(BaseModel):
    quotation_id: UUID
    notes: str | None = Field(default=None, max_length=1000)


class MilestoneCreateIn(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    due_date: date | None = None


class MilestoneUpdateIn(BaseModel):
    status: Literal["in_progress", "completed"]
    notes: str | None = Field(default=None, max_length=2000)


class InvoiceCreateIn(BaseModel):
    due_date: date | None = None
    notes: str | None = Field(default=None, max_length=1500)


class PaymentRecordIn(BaseModel):
    amount: Decimal = Field(gt=0, le=Decimal("1000000000000"))
    method: Literal["bank_transfer", "upi", "cheque", "cash", "other"] = "bank_transfer"
    reference: str = Field(min_length=2, max_length=120)
    notes: str | None = Field(default=None, max_length=1000)


class ReviewCreateIn(BaseModel):
    rating: int = Field(ge=1, le=5)
    title: str = Field(min_length=2, max_length=140)
    comment: str = Field(min_length=5, max_length=3000)


class DisputeCreateIn(BaseModel):
    purchase_order_id: UUID
    category: Literal["delivery_delay", "quality", "payment", "scope", "other"]
    title: str = Field(min_length=4, max_length=200)
    description: str = Field(min_length=10, max_length=4000)


# --------------------------------------------------------------------------- admin
class VerificationReviewIn(BaseModel):
    outcome: Literal["verified", "rejected", "expired"]
    reason: str = Field(min_length=3, max_length=1000)
    expires_at: datetime | None = None

    @field_validator("expires_at")
    @classmethod
    def _expires(cls, value: datetime | None) -> datetime | None:
        return _ensure_aware_utc(value) if value else value


class AdminUserStatusIn(BaseModel):
    is_active: bool


class DisputeResolveIn(BaseModel):
    outcome: Literal["resolved", "rejected"]
    resolution: str = Field(min_length=5, max_length=4000)


class MatchingWeightsIn(BaseModel):
    category_id: UUID | None = None
    weights: dict[str, float]

    @field_validator("weights")
    @classmethod
    def _weights(cls, value: dict[str, float]) -> dict[str, float]:
        expected = {"category", "specification", "location", "price", "delivery", "reliability"}
        if set(value.keys()) != expected:
            raise ValueError(f"Weights must contain exactly: {sorted(expected)}")
        cleaned: dict[str, float] = {}
        for key, raw in value.items():
            try:
                number = float(raw)
            except (TypeError, ValueError) as exc:
                raise ValueError(f"Weight '{key}' must be a number") from exc
            if number < 0 or number > 100:
                raise ValueError("Each weight must be between 0 and 100")
            cleaned[key] = round(number, 2)
        total = round(sum(cleaned.values()), 2)
        if abs(total - 100.0) > 0.01:
            raise ValueError(f"Weights must sum to 100 (currently {total})")
        return cleaned


# --------------------------------------------------------------------------- AI
class RequirementExtractIn(BaseModel):
    text: str = Field(min_length=10, max_length=6000)
    category_hint: str | None = Field(default=None, max_length=80)


class NegotiationDraftIn(BaseModel):
    quotation_id: UUID
    party: Literal["buyer", "vendor"]
    intent: Literal["clarification", "counter_offer", "response", "follow_up"]
    notes: str | None = Field(default=None, max_length=1500)
