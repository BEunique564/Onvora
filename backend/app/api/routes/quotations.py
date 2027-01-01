"""Quotations, revisions, buyer<>vendor negotiation messages and counter-offers."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, File, UploadFile
from sqlalchemy import func, select

from app.api.deps import CurrentAuth, DbSession
from app.core.clock import utcnow
from app.core.config import get_settings
from app.core.errors import ConflictError, NotFoundError, ValidationError
from app.models.core import Organisation
from app.models.enums import DocumentKind, QuotationStatus, RequestStatus
from app.models.files import Document
from app.models.quotation import (
    Quotation,
    QuotationAttachment,
    QuotationVersion,
)
from app.models.request import ProcurementRequest
from app.models.vendor import Vendor
from app.schemas.procurement import (
    CounterOfferCreate,
    CounterOfferDeclineIn,
    MessageCreate,
    QuotationRevise,
    WithdrawIn,
)
from app.services import quotations as quotation_service
from app.services.access import require_org, require_vendor
from app.services.audit import log_audit
from app.services.files import store_document, validate_upload
from app.services.serializers import attachment_dict, iso, quotation_dict

router = APIRouter(prefix="/quotations", tags=["quotations"])

MAX_QUOTE_ATTACHMENTS = 5


def _quote_attachments(db, quotation_id: uuid.UUID) -> list[dict[str, Any]]:
    docs = db.execute(
        select(Document)
        .join(QuotationAttachment, QuotationAttachment.document_id == Document.id)
        .where(QuotationAttachment.quotation_id == quotation_id)
        .order_by(QuotationAttachment.created_at.asc())
    ).scalars()
    return [attachment_dict(doc) for doc in docs]


def _quote_detail(db, auth, quotation_id: uuid.UUID) -> dict[str, Any]:
    quote, party = quotation_service.get_quote_or_404(db, auth, quotation_id)
    payload = quotation_dict(db, quote)
    req = db.get(ProcurementRequest, quote.request_id)
    payload["attachments"] = _quote_attachments(db, quote.id)
    payload["my_party"] = party
    payload["request"] = (
        {
            "id": str(req.id),
            "reference_code": req.reference_code,
            "title": req.title,
            "status": req.status.value,
            "quotation_deadline": iso(req.quotation_deadline),
            "bidding_mode": req.bidding_mode.value,
        }
        if req
        else None
    )
    payload["negotiation"] = quotation_service.negotiation_thread(db, auth, quotation_id)
    payload["can_revise"] = (
        party == "vendor"
        and req is not None
        and req.status == RequestStatus.OPEN
        and req.quotation_deadline > utcnow()
        and quote.status
        in {QuotationStatus.SUBMITTED, QuotationStatus.CLARIFICATION_REQUESTED, QuotationStatus.REVISED}
    )
    return payload


@router.get("")
def list_quotations(auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    items: list[dict[str, Any]] = []
    if auth.user.account_type.value == "vendor":
        vendor, _member = require_vendor(db, auth, "quotation.submit")
        quotes = list(
            db.execute(
                select(Quotation).where(Quotation.vendor_id == vendor.id).order_by(Quotation.submitted_at.desc())
            ).scalars()
        )
        for quote in quotes:
            req = db.get(ProcurementRequest, quote.request_id)
            org = db.get(Organisation, req.organisation_id) if req else None
            items.append(
                {
                    "id": str(quote.id),
                    "request_id": str(quote.request_id),
                    "request_title": req.title if req else None,
                    "request_reference": req.reference_code if req else None,
                    "request_deadline": iso(req.quotation_deadline) if req else None,
                    "buyer_organisation": org.name if org else None,
                    "status": quote.status.value,
                    "version_number": quote.version_number,
                    "currency": quote.currency,
                    "total_amount": float(quote.total_amount),
                    "delivery_days": quote.delivery_days,
                    "validity_until": iso(quote.validity_until),
                    "submitted_at": iso(quote.submitted_at),
                    "revised_at": iso(quote.revised_at),
                }
            )
        return {"items": items, "total": len(items)}

    org_row, _member = require_org(db, auth, "quotation.view")
    rows = db.execute(
        select(Quotation, ProcurementRequest, Vendor)
        .join(ProcurementRequest, ProcurementRequest.id == Quotation.request_id)
        .join(Vendor, Vendor.id == Quotation.vendor_id)
        .where(ProcurementRequest.organisation_id == org_row.id)
        .order_by(Quotation.submitted_at.desc())
    ).all()
    for quote, req, vendor in rows:
        items.append(
            {
                "id": str(quote.id),
                "request_id": str(quote.request_id),
                "request_title": req.title,
                "request_reference": req.reference_code,
                "request_status": req.status.value,
                "vendor_id": str(vendor.id),
                "vendor_name": vendor.display_name,
                "vendor_verified": vendor.verification_status.value == "verified",
                "status": quote.status.value,
                "version_number": quote.version_number,
                "currency": quote.currency,
                "total_amount": float(quote.total_amount),
                "delivery_days": quote.delivery_days,
                "submitted_at": iso(quote.submitted_at),
                "revised_at": iso(quote.revised_at),
            }
        )
    return {"items": items, "total": len(items)}


@router.get("/{quotation_id}")
def get_quotation(quotation_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    return _quote_detail(db, auth, quotation_id)


@router.get("/{quotation_id}/versions")
def list_versions(quotation_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    quote, _party = quotation_service.get_quote_or_404(db, auth, quotation_id)
    versions = list(
        db.execute(
            select(QuotationVersion)
            .where(QuotationVersion.quotation_id == quote.id)
            .order_by(QuotationVersion.version_number.desc())
        ).scalars()
    )
    return {
        "quotation_id": str(quote.id),
        "current_version": quote.version_number,
        "items": [
            {
                "version_number": v.version_number,
                "total_amount": float(v.total_amount),
                "change_summary": v.change_summary,
                "snapshot": v.snapshot,
                "created_at": iso(v.created_at),
            }
            for v in versions
        ],
    }


@router.post("/{quotation_id}/revise")
def revise_quotation(
    quotation_id: uuid.UUID, data: QuotationRevise, auth: CurrentAuth, db: DbSession
) -> dict[str, Any]:
    quote = quotation_service.revise_quotation(db, auth, quotation_id, data)
    return quotation_dict(db, quote)


@router.post("/{quotation_id}/withdraw")
def withdraw_quotation(quotation_id: uuid.UUID, data: WithdrawIn, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    quote = quotation_service.withdraw_quotation(db, auth, quotation_id, data.reason)
    return quotation_dict(db, quote)


# --------------------------------------------------------------------------- attachments
@router.post("/{quotation_id}/attachments", status_code=201)
async def upload_quote_attachment(
    quotation_id: uuid.UUID, auth: CurrentAuth, db: DbSession, file: UploadFile = File(...)
) -> dict[str, Any]:
    vendor, _member = require_vendor(db, auth, "quotation.submit")
    quote = db.get(Quotation, quotation_id)
    if not quote or quote.vendor_id != vendor.id:
        raise NotFoundError("Quotation not found")
    req = db.get(ProcurementRequest, quote.request_id)
    if not req or req.status != RequestStatus.OPEN or req.quotation_deadline <= utcnow():
        raise ConflictError("Attachments can only be added while quotations are open", code="QUOTES_CLOSED")
    if quote.status not in {
        QuotationStatus.SUBMITTED,
        QuotationStatus.CLARIFICATION_REQUESTED,
        QuotationStatus.REVISED,
    }:
        raise ConflictError("Attachments cannot be added to this quotation", code="QUOTE_NOT_EDITABLE")
    count = int(
        db.execute(
            select(func.count(QuotationAttachment.id)).where(QuotationAttachment.quotation_id == quote.id)
        ).scalar_one()
    )
    if count >= MAX_QUOTE_ATTACHMENTS:
        raise ValidationError(f"A quotation can have at most {MAX_QUOTE_ATTACHMENTS} attachments")
    raw = await file.read(get_settings().max_upload_bytes + 1)
    upload = validate_upload(file.filename or "attachment", raw)
    doc = store_document(
        db,
        upload=upload,
        kind=DocumentKind.QUOTATION_ATTACHMENT,
        uploaded_by=auth.user.id,
        organisation_id=req.organisation_id,
        vendor_id=vendor.id,
    )
    db.add(QuotationAttachment(quotation_id=quote.id, document_id=doc.id, uploaded_by=auth.user.id))
    log_audit(
        db,
        action="quotation.attachment_uploaded",
        entity_type="quotation",
        entity_id=quote.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=req.organisation_id,
        vendor_id=vendor.id,
        meta={"document_id": str(doc.id), "filename": doc.filename, "size_bytes": doc.size_bytes},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    return attachment_dict(doc)


@router.delete("/{quotation_id}/attachments/{document_id}")
def delete_quote_attachment(
    quotation_id: uuid.UUID, document_id: uuid.UUID, auth: CurrentAuth, db: DbSession
) -> dict[str, bool]:
    vendor, _member = require_vendor(db, auth, "quotation.submit")
    quote = db.get(Quotation, quotation_id)
    if not quote or quote.vendor_id != vendor.id:
        raise NotFoundError("Quotation not found")
    req = db.get(ProcurementRequest, quote.request_id)
    if not req or req.status != RequestStatus.OPEN or req.quotation_deadline <= utcnow():
        raise ConflictError("Locked quotations cannot be modified", code="QUOTES_CLOSED")
    link = db.execute(
        select(QuotationAttachment).where(
            QuotationAttachment.quotation_id == quote.id, QuotationAttachment.document_id == document_id
        )
    ).scalar_one_or_none()
    if not link:
        raise NotFoundError("Attachment not found")
    doc = db.get(Document, document_id)
    db.delete(link)
    db.flush()
    if doc:
        db.delete(doc)
    log_audit(
        db,
        action="quotation.attachment_removed",
        entity_type="quotation",
        entity_id=quote.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=req.organisation_id,
        vendor_id=vendor.id,
        meta={"document_id": str(document_id)},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    return {"ok": True}


# --------------------------------------------------------------------------- negotiation
@router.get("/{quotation_id}/negotiation")
def get_negotiation(quotation_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    return quotation_service.negotiation_thread(db, auth, quotation_id)


@router.post("/{quotation_id}/messages", status_code=201)
def send_message(quotation_id: uuid.UUID, data: MessageCreate, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    message = quotation_service.post_message(db, auth, quotation_id, data)
    return {
        "id": str(message.id),
        "negotiation_id": str(message.negotiation_id),
        "sender_party": message.sender_party,
        "kind": message.kind.value,
        "body": message.body,
        "is_ai_drafted": message.is_ai_drafted,
        "attachment_id": str(message.attachment_id) if message.attachment_id else None,
        "created_at": iso(message.created_at),
    }


@router.post("/{quotation_id}/counter-offers", status_code=201)
def create_counter_offer(
    quotation_id: uuid.UUID, data: CounterOfferCreate, auth: CurrentAuth, db: DbSession
) -> dict[str, Any]:
    offer = quotation_service.propose_counter_offer(db, auth, quotation_id, data)
    return {
        "id": str(offer.id),
        "quotation_id": str(offer.quotation_id),
        "proposed_by_party": offer.proposed_by_party,
        "proposed_subtotal": float(offer.proposed_subtotal),
        "proposed_total_amount": float(offer.proposed_total_amount),
        "delivery_days": offer.delivery_days,
        "warranty_months": offer.warranty_months,
        "payment_terms": offer.payment_terms,
        "message": offer.message,
        "status": offer.status.value,
        "created_at": iso(offer.created_at),
    }


@router.post("/counter-offers/{counter_offer_id}/accept")
def accept_counter_offer(
    counter_offer_id: uuid.UUID, auth: CurrentAuth, db: DbSession, data: CounterOfferDeclineIn | None = None
) -> dict[str, Any]:
    offer = quotation_service.respond_counter_offer(
        db, auth, counter_offer_id, accept=True, message=data.message if data else None
    )
    return {
        "id": str(offer.id),
        "status": offer.status.value,
        "quotation_id": str(offer.quotation_id),
        "responded_at": iso(offer.responded_at),
    }


@router.post("/counter-offers/{counter_offer_id}/decline")
def decline_counter_offer(
    counter_offer_id: uuid.UUID, auth: CurrentAuth, db: DbSession, data: CounterOfferDeclineIn | None = None
) -> dict[str, Any]:
    offer = quotation_service.respond_counter_offer(
        db, auth, counter_offer_id, accept=False, message=data.message if data else None
    )
    return {
        "id": str(offer.id),
        "status": offer.status.value,
        "quotation_id": str(offer.quotation_id),
        "responded_at": iso(offer.responded_at),
    }


@router.post("/counter-offers/{counter_offer_id}/withdraw")
def withdraw_counter_offer(counter_offer_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    offer = quotation_service.withdraw_counter_offer(db, auth, counter_offer_id)
    return {"id": str(offer.id), "status": offer.status.value}
