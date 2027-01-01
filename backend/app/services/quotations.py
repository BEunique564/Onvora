"""Quotation submission, revisions, comparison, negotiation and counter-offers."""

from __future__ import annotations

import uuid
from datetime import UTC
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import utcnow
from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from app.core.money import compute_totals, verify_client_totals
from app.core.money import money as to_money
from app.models.core import User
from app.models.enums import (
    NegotiationMessageKind,
    NotificationType,
    QuotationStatus,
    RequestStatus,
)
from app.models.files import Document
from app.models.quotation import (
    CounterOffer,
    Negotiation,
    NegotiationMessage,
    Quotation,
    QuotationItem,
    QuotationVersion,
)
from app.models.request import ProcurementRequest
from app.models.vendor import Vendor, VendorMember
from app.schemas.procurement import (
    CounterOfferCreate,
    MessageCreate,
    QuotationCreate,
    QuotationRevise,
)
from app.services.access import AuthContext, get_org_for_user, require_vendor
from app.services.audit import log_audit
from app.services.notifications import notify_org_admins, notify_vendor_members
from app.services.requests import (
    vendor_can_view_request,
    vendor_category_ids,
    vendor_invitation_map,
)

PARTIES = {"buyer", "vendor"}


# --------------------------------------------------------------------------- helpers
def _clean_compliance(data: QuotationCreate) -> list[dict[str, Any]]:
    cleaned: list[dict[str, Any]] = []
    seen: set[str] = set()
    for entry in data.spec_compliance:
        name = entry.specification.strip()
        if not name:
            continue
        key = name.lower()
        if key in seen:
            continue
        seen.add(key)
        cleaned.append({"specification": name, "status": entry.status, "note": (entry.note or "").strip() or None})
    return cleaned


def _snapshot(quote: Quotation, items: list[QuotationItem], change_summary: str | None = None) -> dict[str, Any]:
    return {
        "quotation_id": str(quote.id),
        "request_id": str(quote.request_id),
        "vendor_id": str(quote.vendor_id),
        "version_number": quote.version_number,
        "currency": quote.currency,
        "items": [
            {
                "description": i.description,
                "unit": i.unit,
                "quantity": str(i.quantity),
                "unit_price": str(i.unit_price),
                "amount": str(i.amount),
            }
            for i in items
        ],
        "items_subtotal": str(quote.items_subtotal),
        "negotiated_adjustment": str(quote.negotiated_adjustment),
        "subtotal": str(quote.subtotal),
        "tax_rate": str(quote.tax_rate),
        "tax_amount": str(quote.tax_amount),
        "transport_amount": str(quote.transport_amount),
        "installation_amount": str(quote.installation_amount),
        "other_charges_amount": str(quote.other_charges_amount),
        "other_charges_description": quote.other_charges_description,
        "total_amount": str(quote.total_amount),
        "delivery_days": quote.delivery_days,
        "warranty_months": quote.warranty_months,
        "warranty_terms": quote.warranty_terms,
        "payment_terms": quote.payment_terms,
        "validity_until": quote.validity_until.isoformat() if quote.validity_until else None,
        "technical_proposal": quote.technical_proposal,
        "exclusions": quote.exclusions,
        "assumptions": quote.assumptions,
        "additional_conditions": quote.additional_conditions,
        "spec_compliance": quote.spec_compliance or [],
        "change_summary": change_summary,
    }


def _write_version(
    db: Session,
    quote: Quotation,
    items: list[QuotationItem],
    *,
    actor_id: uuid.UUID | None,
    change_summary: str | None = None,
) -> QuotationVersion:
    version = QuotationVersion(
        quotation_id=quote.id,
        request_id=quote.request_id,
        vendor_id=quote.vendor_id,
        version_number=quote.version_number,
        snapshot=_snapshot(quote, items, change_summary),
        total_amount=quote.total_amount,
        change_summary=change_summary,
        created_by=actor_id,
    )
    db.add(version)
    return version


def _replace_items(db: Session, quote: Quotation, items: list[dict[str, Any]]) -> list[QuotationItem]:
    db.execute(QuotationItem.__table__.delete().where(QuotationItem.quotation_id == quote.id))
    rows: list[QuotationItem] = []
    for index, item in enumerate(items):
        row = QuotationItem(
            quotation_id=quote.id,
            description=item["description"],
            unit=item["unit"],
            quantity=item["quantity"],
            unit_price=item["unit_price"],
            amount=item["amount"],
            display_order=index,
        )
        db.add(row)
        rows.append(row)
    db.flush()
    return rows


def _apply_quote_fields(
    quote: Quotation,
    data: QuotationCreate | QuotationRevise,
    computed: dict[str, Any],
    *,
    negotiated_adjustment: Decimal | None = None,
) -> None:
    quote.currency = data.currency
    quote.items_subtotal = computed["items_subtotal"]
    quote.negotiated_adjustment = (
        negotiated_adjustment if negotiated_adjustment is not None else computed["negotiated_adjustment"]
    )
    quote.subtotal = computed["subtotal"]
    quote.tax_rate = computed["tax_rate"]
    quote.tax_amount = computed["tax_amount"]
    quote.transport_amount = computed["transport_amount"]
    quote.installation_amount = computed["installation_amount"]
    quote.other_charges_amount = computed["other_charges_amount"]
    quote.other_charges_description = (data.other_charges_description or "").strip() or None
    quote.total_amount = computed["total_amount"]
    quote.delivery_days = data.delivery_days
    quote.warranty_months = data.warranty_months
    quote.warranty_terms = (data.warranty_terms or "").strip() or None
    quote.payment_terms = (data.payment_terms or "").strip() or None
    quote.technical_proposal = (data.technical_proposal or "").strip() or None
    quote.exclusions = (data.exclusions or "").strip() or None
    quote.assumptions = (data.assumptions or "").strip() or None
    quote.additional_conditions = (data.additional_conditions or "").strip() or None
    quote.validity_until = data.validity_until
    quote.spec_compliance = _clean_compliance(data)


def _compute(data: QuotationCreate | QuotationRevise) -> dict[str, Any]:
    computed = compute_totals(
        [
            {"description": i.description, "unit": i.unit, "quantity": i.quantity, "unit_price": i.unit_price}
            for i in data.items
        ],
        data.tax_rate,
        data.transport_amount,
        data.installation_amount,
        data.other_charges_amount,
    )
    verify_client_totals(
        computed,
        {
            "subtotal": data.subtotal,
            "tax_amount": data.tax_amount,
            "total_amount": data.total_amount,
        },
    )
    return computed


def _request_for_vendor(db: Session, vendor_id: uuid.UUID, request_id: uuid.UUID) -> ProcurementRequest:
    req = db.get(ProcurementRequest, request_id)
    if not req:
        raise NotFoundError("Request not found")
    cats = vendor_category_ids(db, vendor_id)
    invites = vendor_invitation_map(db, vendor_id)
    if not vendor_can_view_request(req, vendor_id=vendor_id, category_ids=cats, invitation=invites.get(req.id)):
        raise NotFoundError("Request not found")
    return req


def _ensure_open_for_quotes(req: ProcurementRequest) -> None:
    now = utcnow()
    if req.status == RequestStatus.EXPIRED or (req.status == RequestStatus.OPEN and req.quotation_deadline <= now):
        raise ConflictError(
            f"Quotation deadline passed on {req.quotation_deadline.astimezone(UTC).strftime('%d %b %Y, %H:%M UTC')}",
            code="DEADLINE_PASSED",
        )
    if req.status != RequestStatus.OPEN:
        raise ConflictError("This request is not accepting quotations", code="QUOTES_CLOSED")


# --------------------------------------------------------------------------- submission / revision
def create_quotation(
    db: Session, auth: AuthContext, request_id: uuid.UUID, data: QuotationCreate, *, commit: bool = True
) -> Quotation:
    vendor, _member = require_vendor(db, auth, "quotation.submit")
    req = _request_for_vendor(db, vendor.id, request_id)
    _ensure_open_for_quotes(req)
    if data.currency != req.currency:
        raise ValidationError(f"Quotations for this request must be in {req.currency}", code="CURRENCY_MISMATCH")
    computed = _compute(data)
    now = utcnow()
    quote = db.execute(
        select(Quotation).where(Quotation.request_id == req.id, Quotation.vendor_id == vendor.id)
    ).scalar_one_or_none()
    if quote and quote.status != QuotationStatus.WITHDRAWN:
        raise ConflictError(
            "You already have an active quotation for this request. Revise it instead of submitting a new one.",
            code="QUOTE_ALREADY_SUBMITTED",
            details={"quotation_id": str(quote.id)},
        )
    if quote:
        quote.version_number += 1
        quote.status = QuotationStatus.SUBMITTED
        quote.withdrawal_reason = None
        quote.submitted_at = now
        quote.revised_at = None
        quote.created_by = auth.user.id
        change_summary = "Resubmitted after withdrawal" if quote.version_number > 1 else None
    else:
        quote = Quotation(
            request_id=req.id,
            vendor_id=vendor.id,
            created_by=auth.user.id,
            status=QuotationStatus.SUBMITTED,
            version_number=1,
            submitted_at=now,
        )
        change_summary = None
    _apply_quote_fields(quote, data, computed)
    if quote not in db:
        db.add(quote)
    db.flush()
    items = _replace_items(db, quote, computed["items"])
    _write_version(db, quote, items, actor_id=auth.user.id, change_summary=change_summary)
    log_audit(
        db,
        action="quotation.submitted",
        entity_type="quotation",
        entity_id=quote.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=req.organisation_id,
        vendor_id=vendor.id,
        meta={"request_id": str(req.id), "version": quote.version_number, "total_amount": str(quote.total_amount)},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    notify_org_admins(
        db,
        req.organisation_id,
        type=NotificationType.QUOTATION,
        title="New quotation received",
        body=f'{vendor.display_name} submitted a quotation for "{req.title}" ({req.reference_code}).',
        link=f"/requirements/{req.id}?tab=quotes",
        entity_type="quotation",
        entity_id=quote.id,
        exclude_user_id=auth.user.id,
    )
    if commit:
        db.commit()
        db.refresh(quote)
    else:
        db.flush()
    return quote


def revise_quotation(db: Session, auth: AuthContext, quotation_id: uuid.UUID, data: QuotationRevise) -> Quotation:
    vendor, _member = require_vendor(db, auth, "quotation.submit")
    quote = db.get(Quotation, quotation_id)
    if not quote or quote.vendor_id != vendor.id:
        raise NotFoundError("Quotation not found")
    req = db.get(ProcurementRequest, quote.request_id)
    if not req:
        raise NotFoundError("Request not found")
    _ensure_open_for_quotes(req)
    if quote.status not in {
        QuotationStatus.SUBMITTED,
        QuotationStatus.CLARIFICATION_REQUESTED,
        QuotationStatus.REVISED,
    }:
        raise ConflictError("This quotation can no longer be revised", code="QUOTE_NOT_REVISABLE")
    if data.currency != req.currency:
        raise ValidationError(f"Quotations for this request must be in {req.currency}", code="CURRENCY_MISMATCH")
    computed = _compute(data)
    now = utcnow()
    quote.version_number += 1
    quote.status = QuotationStatus.REVISED
    quote.revised_at = now
    quote.submitted_at = quote.submitted_at
    # A manual revision resets any negotiated adjustment from earlier counter-offer acceptances.
    _apply_quote_fields(quote, data, computed)
    db.flush()
    items = _replace_items(db, quote, computed["items"])
    change_summary = (data.change_summary or "").strip()[:400] or "Revised quotation"
    _write_version(db, quote, items, actor_id=auth.user.id, change_summary=change_summary)
    log_audit(
        db,
        action="quotation.revised",
        entity_type="quotation",
        entity_id=quote.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=req.organisation_id,
        vendor_id=vendor.id,
        meta={"request_id": str(req.id), "version": quote.version_number, "total_amount": str(quote.total_amount)},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    notify_org_admins(
        db,
        req.organisation_id,
        type=NotificationType.QUOTATION_REVISED,
        title="Quotation revised",
        body=f'{vendor.display_name} revised its quotation for "{req.title}" (v{quote.version_number}).',
        link=f"/requirements/{req.id}?tab=quotes",
        entity_type="quotation",
        entity_id=quote.id,
        exclude_user_id=auth.user.id,
    )
    db.commit()
    db.refresh(quote)
    return quote


def withdraw_quotation(db: Session, auth: AuthContext, quotation_id: uuid.UUID, reason: str) -> Quotation:
    vendor, _member = require_vendor(db, auth, "quotation.withdraw")
    quote = db.get(Quotation, quotation_id)
    if not quote or quote.vendor_id != vendor.id:
        raise NotFoundError("Quotation not found")
    if quote.status not in {
        QuotationStatus.SUBMITTED,
        QuotationStatus.CLARIFICATION_REQUESTED,
        QuotationStatus.REVISED,
    }:
        raise ConflictError("Only active quotations can be withdrawn", code="QUOTE_NOT_WITHDRAWABLE")
    req = db.get(ProcurementRequest, quote.request_id)
    quote.status = QuotationStatus.WITHDRAWN
    quote.withdrawal_reason = reason.strip()
    log_audit(
        db,
        action="quotation.withdrawn",
        entity_type="quotation",
        entity_id=quote.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=req.organisation_id if req else None,
        vendor_id=vendor.id,
        meta={"reason": reason},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    if req:
        notify_org_admins(
            db,
            req.organisation_id,
            type=NotificationType.QUOTATION,
            title="Quotation withdrawn",
            body=f'{vendor.display_name} withdrew its quotation for "{req.title}".',
            link=f"/requirements/{req.id}?tab=quotes",
            entity_type="quotation",
            entity_id=quote.id,
        )
    db.commit()
    db.refresh(quote)
    return quote


# --------------------------------------------------------------------------- access & read
def party_for_quotation(db: Session, auth: AuthContext, quote: Quotation, *, write: bool = False) -> str | None:
    req = db.get(ProcurementRequest, quote.request_id)
    if not req:
        return None
    if auth.user.account_type.value == "buyer":
        found = get_org_for_user(db, auth.user.id)
        if found and found[0].id == req.organisation_id:
            from app.services.access import ORG_PERMISSIONS

            allowed = "negotiation.manage" if write else "quotation.view"
            if allowed in ORG_PERMISSIONS[found[1].role]:
                return "buyer"
        return None
    if auth.user.account_type.value == "vendor":
        row = db.execute(
            select(VendorMember).where(VendorMember.user_id == auth.user.id, VendorMember.vendor_id == quote.vendor_id)
        ).scalar_one_or_none()
        if row:
            return "vendor"
    return None


def get_quote_or_404(
    db: Session, auth: AuthContext, quotation_id: uuid.UUID, *, write: bool = False
) -> tuple[Quotation, str]:
    quote = db.get(Quotation, quotation_id)
    if not quote:
        raise NotFoundError("Quotation not found")
    party = party_for_quotation(db, auth, quote, write=write)
    if not party:
        raise NotFoundError("Quotation not found")
    return quote, party


def quotation_history(db: Session, quotation_id: uuid.UUID) -> list[QuotationVersion]:
    return list(
        db.execute(
            select(QuotationVersion)
            .where(QuotationVersion.quotation_id == quotation_id)
            .order_by(QuotationVersion.version_number.asc())
        ).scalars()
    )


# --------------------------------------------------------------------------- negotiation
def _get_or_create_negotiation(db: Session, quote: Quotation) -> Negotiation:
    req = db.get(ProcurementRequest, quote.request_id)
    negotiation = db.execute(select(Negotiation).where(Negotiation.quotation_id == quote.id)).scalar_one_or_none()
    if negotiation:
        return negotiation
    negotiation = Negotiation(
        quotation_id=quote.id,
        request_id=quote.request_id,
        organisation_id=req.organisation_id,
        vendor_id=quote.vendor_id,
        status="open",
    )
    db.add(negotiation)
    db.flush()
    return negotiation


def _validate_attachment(db: Session, auth: AuthContext, document_id: uuid.UUID) -> Document:
    from app.models.enums import DocumentKind

    doc = db.get(Document, document_id)
    if not doc or doc.kind != DocumentKind.MESSAGE_ATTACHMENT or doc.uploaded_by != auth.user.id:
        raise ValidationError("Attachment is invalid or does not belong to you", code="INVALID_ATTACHMENT")
    return doc


def _ensure_negotiable(quote: Quotation, req: ProcurementRequest) -> None:
    if quote.status not in {
        QuotationStatus.SUBMITTED,
        QuotationStatus.CLARIFICATION_REQUESTED,
        QuotationStatus.REVISED,
    }:
        raise ConflictError("Negotiation is closed for this quotation", code="NEGOTIATION_CLOSED")
    if req.status in {RequestStatus.AWARDED, RequestStatus.CANCELLED, RequestStatus.DRAFT}:
        raise ConflictError("Negotiation is closed for this request", code="NEGOTIATION_CLOSED")


def ask_clarification(db: Session, auth: AuthContext, quotation_id: uuid.UUID, body: str) -> NegotiationMessage:
    quote, party = get_quote_or_404(db, auth, quotation_id, write=True)
    if party != "buyer":
        raise ForbiddenError("Only the buyer can request clarification")
    req = db.get(ProcurementRequest, quote.request_id)
    _ensure_negotiable(quote, req)
    negotiation = _get_or_create_negotiation(db, quote)
    message = NegotiationMessage(
        negotiation_id=negotiation.id,
        sender_user_id=auth.user.id,
        sender_party="buyer",
        kind=NegotiationMessageKind.CLARIFICATION,
        body=body.strip(),
    )
    db.add(message)
    if quote.status in {QuotationStatus.SUBMITTED, QuotationStatus.REVISED}:
        quote.status = QuotationStatus.CLARIFICATION_REQUESTED
    db.flush()
    log_audit(
        db,
        action="negotiation.clarification_requested",
        entity_type="quotation",
        entity_id=quote.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=req.organisation_id,
        vendor_id=quote.vendor_id,
        meta={"message_id": str(message.id)},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    notify_vendor_members(
        db,
        quote.vendor_id,
        type=NotificationType.CLARIFICATION,
        title="Buyer requested clarification",
        body=f"{req.title} ({req.reference_code}): {body.strip()[:240]}",
        link=f"/vendor/quotes/{quote.id}",
        entity_type="quotation",
        entity_id=quote.id,
        exclude_user_id=auth.user.id,
    )
    db.commit()
    db.refresh(message)
    return message


def post_message(db: Session, auth: AuthContext, quotation_id: uuid.UUID, data: MessageCreate) -> NegotiationMessage:
    quote, party = get_quote_or_404(db, auth, quotation_id, write=True)
    req = db.get(ProcurementRequest, quote.request_id)
    _ensure_negotiable(quote, req)
    if len(data.attachment_ids) > 1:
        raise ValidationError("Attach one file per message", code="TOO_MANY_ATTACHMENTS")
    attachment_id: uuid.UUID | None = None
    if data.attachment_ids:
        doc = _validate_attachment(db, auth, data.attachment_ids[0])
        attachment_id = doc.id
    negotiation = _get_or_create_negotiation(db, quote)
    kind_value = data.kind
    if party == "vendor" and kind_value == "clarification":
        raise ValidationError("Only the buyer can send a clarification request")
    message = NegotiationMessage(
        negotiation_id=negotiation.id,
        sender_user_id=auth.user.id,
        sender_party=party,
        kind=NegotiationMessageKind(kind_value),
        body=data.body.strip(),
        attachment_id=attachment_id,
        is_ai_drafted=bool(data.ai_drafted),
    )
    db.add(message)
    if (
        party == "buyer"
        and kind_value == "clarification"
        and quote.status in {QuotationStatus.SUBMITTED, QuotationStatus.REVISED}
    ):
        quote.status = QuotationStatus.CLARIFICATION_REQUESTED
    db.flush()
    log_audit(
        db,
        action="negotiation.message_sent",
        entity_type="quotation",
        entity_id=quote.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=req.organisation_id,
        vendor_id=quote.vendor_id,
        meta={
            "message_id": str(message.id),
            "kind": message.kind.value,
            "party": party,
            "is_ai_drafted": bool(data.ai_drafted),
        },
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    if party == "buyer":
        notify_vendor_members(
            db,
            quote.vendor_id,
            type=NotificationType.MESSAGE,
            title="New message from buyer",
            body=f"{req.title} ({req.reference_code}): {data.body.strip()[:240]}",
            link=f"/vendor/quotes/{quote.id}",
            entity_type="quotation",
            entity_id=quote.id,
            exclude_user_id=auth.user.id,
        )
    else:
        vendor = db.get(Vendor, quote.vendor_id)
        notify_org_admins(
            db,
            req.organisation_id,
            type=NotificationType.MESSAGE,
            title="New message from vendor",
            body=f'{vendor.display_name if vendor else "Vendor"} on "{req.title}": {data.body.strip()[:240]}',
            link=f"/requirements/{req.id}?tab=quotes&quote={quote.id}",
            entity_type="quotation",
            entity_id=quote.id,
            exclude_user_id=auth.user.id,
        )
    db.commit()
    db.refresh(message)
    return message


def propose_counter_offer(
    db: Session, auth: AuthContext, quotation_id: uuid.UUID, data: CounterOfferCreate
) -> CounterOffer:
    quote, party = get_quote_or_404(db, auth, quotation_id, write=True)
    req = db.get(ProcurementRequest, quote.request_id)
    _ensure_negotiable(quote, req)
    proposed_subtotal = to_money(data.proposed_subtotal, field="proposed_subtotal")
    if proposed_subtotal < 0:
        raise ValidationError("proposed_subtotal cannot be negative")
    computed = compute_totals(
        [
            {
                "description": "Proposed taxable value",
                "unit": "lot",
                "quantity": Decimal("1"),
                "unit_price": proposed_subtotal,
            }
        ],
        quote.tax_rate,
        quote.transport_amount,
        quote.installation_amount,
        quote.other_charges_amount,
    )
    proposed_total = computed["total_amount"]
    negotiation = _get_or_create_negotiation(db, quote)
    pending = list(
        db.execute(
            select(CounterOffer).where(CounterOffer.quotation_id == quote.id, CounterOffer.status == "pending")
        ).scalars()
    )
    for old in pending:
        old.status = "superseded" if old.proposed_by_party == party else "declined"
        old.responded_at = utcnow()
    offer = CounterOffer(
        quotation_id=quote.id,
        negotiation_id=negotiation.id,
        proposed_by_party=party,
        proposed_by_user=auth.user.id,
        proposed_subtotal=proposed_subtotal,
        proposed_total_amount=proposed_total,
        delivery_days=data.delivery_days,
        warranty_months=data.warranty_months,
        payment_terms=(data.payment_terms or "").strip() or None,
        message=(data.message or "").strip() or None,
        status="pending",
    )
    db.add(offer)
    db.flush()
    summary = (data.message or "").strip() or (
        f"Counter-offer: taxable value ₹{proposed_subtotal:,.2f} (total ₹{proposed_total:,.2f}), delivery in {data.delivery_days} day(s)."
    )
    db.add(
        NegotiationMessage(
            negotiation_id=negotiation.id,
            sender_user_id=auth.user.id,
            sender_party=party,
            kind=NegotiationMessageKind.COUNTER_OFFER,
            body=summary,
            counter_offer_id=offer.id,
        )
    )
    log_audit(
        db,
        action="negotiation.counter_offer_proposed",
        entity_type="counter_offer",
        entity_id=offer.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=req.organisation_id,
        vendor_id=quote.vendor_id,
        meta={
            "quotation_id": str(quote.id),
            "proposed_subtotal": str(proposed_subtotal),
            "proposed_total": str(proposed_total),
        },
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    if party == "buyer":
        notify_vendor_members(
            db,
            quote.vendor_id,
            type=NotificationType.COUNTER_OFFER,
            title="Buyer proposed a counter-offer",
            body=f"{req.title} ({req.reference_code}): {summary[:240]}",
            link=f"/vendor/quotes/{quote.id}",
            entity_type="counter_offer",
            entity_id=offer.id,
            exclude_user_id=auth.user.id,
        )
    else:
        vendor = db.get(Vendor, quote.vendor_id)
        notify_org_admins(
            db,
            req.organisation_id,
            type=NotificationType.COUNTER_OFFER,
            title="Vendor proposed a counter-offer",
            body=f'{vendor.display_name if vendor else "Vendor"} on "{req.title}": {summary[:240]}',
            link=f"/requirements/{req.id}?tab=quotes&quote={quote.id}",
            entity_type="counter_offer",
            entity_id=offer.id,
            exclude_user_id=auth.user.id,
        )
    db.commit()
    db.refresh(offer)
    return offer


def respond_counter_offer(
    db: Session, auth: AuthContext, counter_offer_id: uuid.UUID, *, accept: bool, message: str | None
) -> CounterOffer:
    offer = db.get(CounterOffer, counter_offer_id)
    if not offer:
        raise NotFoundError("Counter-offer not found")
    quote = db.get(Quotation, offer.quotation_id)
    if not quote:
        raise NotFoundError("Counter-offer not found")
    party = party_for_quotation(db, auth, quote, write=True)
    if not party:
        raise NotFoundError("Counter-offer not found")
    if offer.proposed_by_party == party:
        raise ForbiddenError("You cannot respond to your own counter-offer")
    if offer.status != "pending":
        raise ConflictError("This counter-offer is no longer pending", code="COUNTER_OFFER_NOT_PENDING")
    req = db.get(ProcurementRequest, quote.request_id)
    now = utcnow()
    response_text = (message or "").strip()
    if accept:
        _ensure_negotiable(quote, req)
        new_taxable = to_money(offer.proposed_subtotal)
        adjustment = (new_taxable - Decimal(str(quote.items_subtotal))).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
        existing_items = [
            {"description": i.description, "unit": i.unit, "quantity": i.quantity, "unit_price": i.unit_price}
            for i in db.execute(
                select(QuotationItem)
                .where(QuotationItem.quotation_id == quote.id)
                .order_by(QuotationItem.display_order.asc())
            ).scalars()
        ]
        computed = compute_totals(
            existing_items,
            quote.tax_rate,
            quote.transport_amount,
            quote.installation_amount,
            quote.other_charges_amount,
            adjustment=adjustment,
        )
        quote.negotiated_adjustment = computed["negotiated_adjustment"]
        quote.subtotal = computed["subtotal"]
        quote.tax_amount = computed["tax_amount"]
        quote.total_amount = computed["total_amount"]
        quote.delivery_days = offer.delivery_days
        if offer.warranty_months is not None:
            quote.warranty_months = offer.warranty_months
        if offer.payment_terms:
            quote.payment_terms = offer.payment_terms
        quote.version_number += 1
        quote.status = QuotationStatus.REVISED
        quote.revised_at = now
        items = list(
            db.execute(
                select(QuotationItem)
                .where(QuotationItem.quotation_id == quote.id)
                .order_by(QuotationItem.display_order.asc())
            ).scalars()
        )
        offer.status = "accepted"
        offer.responded_at = now
        offer.responded_by = auth.user.id
        db.flush()
        _write_version(
            db,
            quote,
            items,
            actor_id=auth.user.id,
            change_summary=f"Counter-offer accepted: taxable value ₹{new_taxable:,.2f} (v{quote.version_number})",
        )
        body = response_text or "Counter-offer accepted. A revised quotation version was issued."
        kind = NegotiationMessageKind.COUNTER_OFFER_RESPONSE
        log_audit(
            db,
            action="negotiation.counter_offer_accepted",
            entity_type="counter_offer",
            entity_id=offer.id,
            actor_user_id=auth.user.id,
            actor_role=auth.role_label,
            organisation_id=req.organisation_id,
            vendor_id=quote.vendor_id,
            meta={
                "quotation_id": str(quote.id),
                "version": quote.version_number,
                "total_amount": str(quote.total_amount),
            },
            ip_address=auth.ip_address,
            user_agent=auth.user_agent,
        )
    else:
        offer.status = "declined"
        offer.responded_at = now
        offer.responded_by = auth.user.id
        body = response_text or "Counter-offer declined."
        kind = NegotiationMessageKind.COUNTER_OFFER_RESPONSE
        log_audit(
            db,
            action="negotiation.counter_offer_declined",
            entity_type="counter_offer",
            entity_id=offer.id,
            actor_user_id=auth.user.id,
            actor_role=auth.role_label,
            organisation_id=req.organisation_id,
            vendor_id=quote.vendor_id,
            meta={"quotation_id": str(quote.id)},
            ip_address=auth.ip_address,
            user_agent=auth.user_agent,
        )
    negotiation = _get_or_create_negotiation(db, quote)
    db.add(
        NegotiationMessage(
            negotiation_id=negotiation.id,
            sender_user_id=auth.user.id,
            sender_party=party,
            kind=kind,
            body=body,
            counter_offer_id=offer.id,
        )
    )
    if offer.proposed_by_party == "buyer":
        notify_org_admins(
            db,
            req.organisation_id,
            type=NotificationType.COUNTER_OFFER,
            title=f"Vendor {'accepted' if accept else 'declined'} your counter-offer",
            body=f"{req.title} ({req.reference_code}): {body[:240]}",
            link=f"/requirements/{req.id}?tab=quotes&quote={quote.id}",
            entity_type="counter_offer",
            entity_id=offer.id,
            exclude_user_id=auth.user.id,
        )
    else:
        notify_vendor_members(
            db,
            quote.vendor_id,
            type=NotificationType.COUNTER_OFFER,
            title=f"Buyer {'accepted' if accept else 'declined'} your counter-offer",
            body=f"{req.title} ({req.reference_code}): {body[:240]}",
            link=f"/vendor/quotes/{quote.id}",
            entity_type="counter_offer",
            entity_id=offer.id,
            exclude_user_id=auth.user.id,
        )
    db.commit()
    db.refresh(offer)
    return offer


def withdraw_counter_offer(db: Session, auth: AuthContext, counter_offer_id: uuid.UUID) -> CounterOffer:
    offer = db.get(CounterOffer, counter_offer_id)
    if not offer:
        raise NotFoundError("Counter-offer not found")
    quote = db.get(Quotation, offer.quotation_id)
    party = party_for_quotation(db, auth, quote, write=True) if quote else None
    if not quote or not party or offer.proposed_by_party != party:
        raise NotFoundError("Counter-offer not found")
    if offer.status != "pending":
        raise ConflictError("Only pending counter-offers can be withdrawn", code="COUNTER_OFFER_NOT_PENDING")
    offer.status = "withdrawn"
    offer.responded_at = utcnow()
    offer.responded_by = auth.user.id
    req = db.get(ProcurementRequest, quote.request_id)
    log_audit(
        db,
        action="negotiation.counter_offer_withdrawn",
        entity_type="counter_offer",
        entity_id=offer.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=req.organisation_id if req else None,
        vendor_id=quote.vendor_id,
        meta={"quotation_id": str(quote.id)},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(offer)
    return offer


def negotiation_thread(db: Session, auth: AuthContext, quotation_id: uuid.UUID) -> dict[str, Any]:
    quote, _party = get_quote_or_404(db, auth, quotation_id, write=False)
    negotiation = db.execute(select(Negotiation).where(Negotiation.quotation_id == quote.id)).scalar_one_or_none()
    if not negotiation:
        return {
            "quotation_id": str(quote.id),
            "negotiation_id": None,
            "status": "open",
            "messages": [],
            "counter_offers": [],
            "pending_counter_offer": None,
        }
    messages = list(
        db.execute(
            select(NegotiationMessage)
            .where(NegotiationMessage.negotiation_id == negotiation.id)
            .order_by(NegotiationMessage.created_at.asc())
        ).scalars()
    )
    offers = list(
        db.execute(
            select(CounterOffer).where(CounterOffer.quotation_id == quote.id).order_by(CounterOffer.created_at.asc())
        ).scalars()
    )
    user_ids = {m.sender_user_id for m in messages if m.sender_user_id}
    names = (
        {u.id: u.full_name for u in db.execute(select(User).where(User.id.in_(user_ids))).scalars()} if user_ids else {}
    )
    doc_ids = {m.attachment_id for m in messages if m.attachment_id}
    docs = (
        {doc.id: doc for doc in db.execute(select(Document).where(Document.id.in_(doc_ids))).scalars()}
        if doc_ids
        else {}
    )

    def offer_dict(o: CounterOffer) -> dict[str, Any]:
        return {
            "id": str(o.id),
            "quotation_id": str(o.quotation_id),
            "proposed_by_party": o.proposed_by_party,
            "proposed_subtotal": float(o.proposed_subtotal),
            "proposed_total_amount": float(o.proposed_total_amount),
            "delivery_days": o.delivery_days,
            "warranty_months": o.warranty_months,
            "payment_terms": o.payment_terms,
            "message": o.message,
            "status": o.status.value,
            "created_at": o.created_at.isoformat().replace("+00:00", "Z") if o.created_at else None,
            "responded_at": o.responded_at.isoformat().replace("+00:00", "Z") if o.responded_at else None,
        }

    msg_payload = []
    for m in messages:
        doc = docs.get(m.attachment_id) if m.attachment_id else None
        msg_payload.append(
            {
                "id": str(m.id),
                "sender_party": m.sender_party,
                "sender_name": names.get(m.sender_user_id)
                if m.sender_user_id
                else ("ONVORA" if m.sender_party == "system" else None),
                "kind": m.kind.value,
                "body": m.body,
                "counter_offer_id": str(m.counter_offer_id) if m.counter_offer_id else None,
                "is_ai_drafted": m.is_ai_drafted,
                "attachment": (
                    {
                        "id": str(doc.id),
                        "filename": doc.filename,
                        "content_type": doc.content_type,
                        "size_bytes": doc.size_bytes,
                    }
                    if doc
                    else None
                ),
                "created_at": m.created_at.isoformat().replace("+00:00", "Z") if m.created_at else None,
            }
        )
    pending = next((o for o in offers if o.status.value == "pending"), None)
    return {
        "quotation_id": str(quote.id),
        "negotiation_id": str(negotiation.id),
        "status": negotiation.status,
        "messages": msg_payload,
        "counter_offers": [offer_dict(o) for o in offers],
        "pending_counter_offer": offer_dict(pending) if pending else None,
        "latest_offer_id": str(offers[-1].id) if offers else None,
    }
