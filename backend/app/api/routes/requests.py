"""Buyer procurement request routes: drafts, publishing, discovery, quotes and awards."""

from __future__ import annotations

import hashlib
import json
import uuid
from typing import Any

from fastapi import APIRouter, File, Header, Query, UploadFile
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import CurrentAuth, DbSession
from app.core.config import get_settings
from app.core.errors import ConflictError, NotFoundError, ValidationError
from app.models.enums import (
    AIAgent,
    AIStatus,
    DocumentKind,
    RequestStatus,
)
from app.models.files import Document
from app.models.quotation import Negotiation, Quotation
from app.models.request import (
    ProcurementRequest,
    RequestAttachment,
    RequestInvitation,
    RequestSpecification,
    VendorMatch,
)
from app.models.vendor import Vendor
from app.schemas.procurement import (
    AwardIn,
    CancelIn,
    PublishIn,
    RequestCreate,
    RequestInviteIn,
    RequestUpdate,
)
from app.services import ai as ai_service
from app.services import awards as award_service
from app.services import bidding as bidding_service
from app.services import requests as request_service
from app.services.access import get_owned_request_else_404, require_org
from app.services.audit import log_audit
from app.services.files import store_document, validate_upload
from app.services.idempotency import run_idempotent
from app.services.serializers import (
    attachment_dict,
    contract_dict,
    iso,
    po_dict,
    quotation_dict,
    request_summary_dict,
    spec_dict,
    vendor_public_dict,
)

router = APIRouter(prefix="/requests", tags=["requests"])

MAX_ATTACHMENTS_PER_REQUEST = 10


# --------------------------------------------------------------------------- serializers
def _documents_for_request(db: Session, request_id: uuid.UUID) -> list[Document]:
    return list(
        db.execute(
            select(Document)
            .join(RequestAttachment, RequestAttachment.document_id == Document.id)
            .where(RequestAttachment.request_id == request_id)
            .order_by(RequestAttachment.created_at.asc())
        ).scalars()
    )


def _match_item(db: Session, row: VendorMatch, vendor: Vendor) -> dict[str, Any]:
    unknown = row.unknown_criteria or []
    completeness = float(row.data_completeness)
    note = None
    if unknown:
        labels = ", ".join(str(u.get("label", u.get("key", ""))) for u in unknown)
        note = (
            f"Based on incomplete information: {completeness:.0f}% of scoring weight had evidence; "
            f"{labels} could not be evaluated."
        )
    return {
        "vendor": vendor_public_dict(db, vendor),
        "score": float(row.score),
        "score_version": row.score_version,
        "data_completeness": completeness,
        "breakdown": row.breakdown or [],
        "matched_criteria": row.matched_criteria or [],
        "unknown_criteria": unknown,
        "unsatisfied_criteria": row.unsatisfied_criteria or [],
        "completeness_note": note,
        "computed_at": iso(row.computed_at),
        "disclaimer": "Recommended match, not a guarantee of suitability. Buyer makes the final decision.",
    }


def _stored_matches(db: Session, req: ProcurementRequest, *, limit: int | None = None) -> list[dict[str, Any]]:
    stmt = (
        select(VendorMatch, Vendor)
        .join(Vendor, Vendor.id == VendorMatch.vendor_id)
        .where(VendorMatch.request_id == req.id, Vendor.is_active.is_(True))
        .order_by(VendorMatch.score.desc(), Vendor.display_name.asc())
    )
    if limit:
        stmt = stmt.limit(limit)
    rows = db.execute(stmt).all()
    return [_match_item(db, row[0], row[1]) for row in rows]


def invitation_payload(db: Session, inv: RequestInvitation) -> dict[str, Any]:
    vendor = db.get(Vendor, inv.vendor_id)
    return {
        "id": str(inv.id),
        "request_id": str(inv.request_id),
        "vendor_id": str(inv.vendor_id),
        "vendor_name": vendor.display_name if vendor else None,
        "vendor_verified": bool(vendor and vendor.verification_status.value == "verified"),
        "status": inv.status.value,
        "message": inv.message,
        "created_at": iso(inv.created_at),
        "responded_at": iso(inv.responded_at),
    }


def _quote_brief(db: Session, quote: Quotation) -> dict[str, Any]:
    vendor = db.get(Vendor, quote.vendor_id)
    return {
        "id": str(quote.id),
        "vendor_id": str(quote.vendor_id),
        "vendor_name": vendor.display_name if vendor else None,
        "status": quote.status.value,
        "version_number": quote.version_number,
        "currency": quote.currency,
        "total_amount": float(quote.total_amount),
        "delivery_days": quote.delivery_days,
        "submitted_at": iso(quote.submitted_at),
        "revised_at": iso(quote.revised_at),
    }


def request_detail(db: Session, req: ProcurementRequest) -> dict[str, Any]:
    payload = request_summary_dict(db, req)
    specs = list(
        db.execute(
            select(RequestSpecification)
            .where(RequestSpecification.request_id == req.id)
            .order_by(RequestSpecification.display_order.asc())
        ).scalars()
    )
    payload.update(
        {
            "specs": [spec_dict(s) for s in specs],
            "quality_standards": req.quality_standards,
            "currency": req.currency,
            "budget_visibility": req.budget_visibility.value,
            "delivery_location_pincode": req.delivery_location_pincode,
            "installation_required": req.installation_required,
            "installation_notes": req.installation_notes,
            "warranty_required": req.warranty_required,
            "payment_terms": req.payment_terms,
            "recurrence_rule": req.recurrence_rule,
            "original_brief": req.original_brief,
            "ai_assisted": req.ai_assisted,
            "ai_interpretation": req.ai_interpretation,
            "ai_session_id": str(req.ai_session_id) if req.ai_session_id else None,
            "confirmed_at": iso(req.confirmed_at),
            "cancelled_at": iso(req.cancelled_at),
            "cancelled_reason": req.cancelled_reason,
            "awarded_quotation_id": str(req.awarded_quotation_id) if req.awarded_quotation_id else None,
            "attachments": [attachment_dict(doc) for doc in _documents_for_request(db, req.id)],
        }
    )
    invitations = list(
        db.execute(
            select(RequestInvitation)
            .where(RequestInvitation.request_id == req.id)
            .order_by(RequestInvitation.created_at.desc())
        ).scalars()
    )
    payload["invitations"] = [invitation_payload(db, inv) for inv in invitations]
    payload["matches"] = _stored_matches(db, req, limit=8) if req.status != RequestStatus.DRAFT else []
    quotes = list(
        db.execute(
            select(Quotation).where(Quotation.request_id == req.id).order_by(Quotation.submitted_at.desc())
        ).scalars()
    )
    payload["quotes"] = [_quote_brief(db, q) for q in quotes]
    if req.awarded_quotation_id:
        from app.models.award import Contract, PurchaseOrder

        po = db.execute(select(PurchaseOrder).where(PurchaseOrder.request_id == req.id)).scalar_one_or_none()
        if po:
            contract = db.execute(select(Contract).where(Contract.purchase_order_id == po.id)).scalar_one_or_none()
            payload["purchase_order"] = {
                "id": str(po.id),
                "po_number": po.po_number,
                "status": po.status.value,
                "total_amount": float(po.total_amount),
                "contract_id": str(contract.id) if contract else None,
                "contract_status": contract.status.value if contract else None,
            }
        else:
            payload["purchase_order"] = None
    else:
        payload["purchase_order"] = None
    return payload


# --------------------------------------------------------------------------- CRUD
@router.post("", status_code=201)
def create_request(
    data: RequestCreate,
    auth: CurrentAuth,
    db: DbSession,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> dict[str, Any]:
    require_org(db, auth, "request.create")

    def _run() -> dict[str, Any]:
        req = request_service.create_request(db, auth, data, commit=False)
        return request_detail(db, req)

    body, status_code, replayed = run_idempotent(
        db,
        auth,
        scope="requests.create",
        key=idempotency_key,
        payload=data.model_dump(mode="json"),
        fn=_run,
        status_code=201,
    )
    return body


@router.get("")
def list_requests(
    auth: CurrentAuth,
    db: DbSession,
    status: str | None = Query(default=None),
    q: str | None = Query(default=None, max_length=120),
    category_id: uuid.UUID | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
) -> dict[str, Any]:
    org, _member = require_org(db, auth)
    request_service.expire_overdue_requests(db)
    base = select(ProcurementRequest).where(ProcurementRequest.organisation_id == org.id)
    counts_rows = db.execute(
        select(ProcurementRequest.status, func.count(ProcurementRequest.id))
        .where(ProcurementRequest.organisation_id == org.id)
        .group_by(ProcurementRequest.status)
    ).all()
    counts = {status_enum.value: 0 for status_enum in RequestStatus}
    for status_enum, count in counts_rows:
        counts[status_enum.value] = int(count)
    stmt = base
    if status:
        valid = {s.value for s in RequestStatus}
        if status not in valid:
            raise ValidationError("Invalid status filter")
        stmt = stmt.where(ProcurementRequest.status == RequestStatus(status))
    if q:
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(ProcurementRequest.title.ilike(pattern) | ProcurementRequest.reference_code.ilike(pattern))
    if category_id:
        stmt = stmt.where(ProcurementRequest.category_id == category_id)
    rows, total, page, page_size = request_service.paginated(
        db, stmt.order_by(ProcurementRequest.created_at.desc()), page=page, page_size=page_size
    )
    items = [request_summary_dict(db, req) for req in rows]
    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "counts": counts,
    }


@router.get("/{request_id}")
def get_request(request_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    org, _member = require_org(db, auth)
    request_service.expire_overdue_requests(db)
    req = get_owned_request_else_404(db, org.id, request_id)
    db.refresh(req)
    return request_detail(db, req)


@router.patch("/{request_id}")
def update_request(request_id: uuid.UUID, data: RequestUpdate, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    req = request_service.update_request(db, auth, request_id, data)
    return request_detail(db, req)


@router.delete("/{request_id}")
def delete_request(request_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, bool]:
    request_service.delete_draft_request(db, auth, request_id)
    return {"ok": True}


@router.post("/{request_id}/publish")
def publish_request(request_id: uuid.UUID, data: PublishIn, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    req = request_service.publish_request(db, auth, request_id, confirmed=data.confirmed)
    return request_detail(db, req)


@router.post("/{request_id}/close")
def close_request(request_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    req = request_service.close_request(db, auth, request_id)
    return request_detail(db, req)


@router.post("/{request_id}/cancel")
def cancel_request(request_id: uuid.UUID, data: CancelIn, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    req = request_service.cancel_request(db, auth, request_id, data.reason)
    return request_detail(db, req)


# --------------------------------------------------------------------------- invitations
@router.post("/{request_id}/invitations", status_code=201)
def invite_vendors(request_id: uuid.UUID, data: RequestInviteIn, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    created = request_service.invite_vendors(db, auth, request_id, data)
    org, _member = require_org(db, auth)
    req = get_owned_request_else_404(db, org.id, request_id)
    invitations = list(
        db.execute(
            select(RequestInvitation)
            .where(RequestInvitation.request_id == req.id)
            .order_by(RequestInvitation.created_at.desc())
        ).scalars()
    )
    if req.status == RequestStatus.OPEN and created:
        request_service.refresh_matches(db, req.id)
    return {"items": [invitation_payload(db, inv) for inv in invitations], "created": len(created)}


# --------------------------------------------------------------------------- attachments
@router.post("/{request_id}/attachments", status_code=201)
async def upload_request_attachment(
    request_id: uuid.UUID, auth: CurrentAuth, db: DbSession, file: UploadFile = File(...)
) -> dict[str, Any]:
    org, _member = require_org(db, auth, "request.edit")
    req = get_owned_request_else_404(db, org.id, request_id)
    if req.status in {RequestStatus.AWARDED, RequestStatus.CANCELLED}:
        raise ConflictError("Attachments cannot be added to a closed request", code="REQUEST_CLOSED")
    existing_count = int(
        db.execute(select(func.count(RequestAttachment.id)).where(RequestAttachment.request_id == req.id)).scalar_one()
    )
    if existing_count >= MAX_ATTACHMENTS_PER_REQUEST:
        raise ValidationError(f"A request can have at most {MAX_ATTACHMENTS_PER_REQUEST} attachments")
    raw = await file.read(get_settings().max_upload_bytes + 1)
    upload = validate_upload(file.filename or "attachment", raw)
    doc = store_document(
        db,
        upload=upload,
        kind=DocumentKind.REQUEST_ATTACHMENT,
        uploaded_by=auth.user.id,
        organisation_id=org.id,
    )
    db.add(RequestAttachment(request_id=req.id, document_id=doc.id, uploaded_by=auth.user.id))
    log_audit(
        db,
        action="request.attachment_uploaded",
        entity_type="procurement_request",
        entity_id=req.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        meta={"document_id": str(doc.id), "filename": doc.filename, "size_bytes": doc.size_bytes},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    return attachment_dict(doc)


@router.delete("/{request_id}/attachments/{document_id}")
def delete_request_attachment(
    request_id: uuid.UUID, document_id: uuid.UUID, auth: CurrentAuth, db: DbSession
) -> dict[str, bool]:
    org, _member = require_org(db, auth, "request.edit")
    req = get_owned_request_else_404(db, org.id, request_id)
    if req.status != RequestStatus.DRAFT:
        raise ConflictError(
            "Attachments on a published request are locked. Only draft requests can be changed.",
            code="REQUEST_NOT_EDITABLE",
        )
    link = db.execute(
        select(RequestAttachment).where(
            RequestAttachment.request_id == req.id, RequestAttachment.document_id == document_id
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
        action="request.attachment_removed",
        entity_type="procurement_request",
        entity_id=req.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        meta={"document_id": str(document_id)},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    return {"ok": True}


# --------------------------------------------------------------------------- matching, quotes, comparison
@router.get("/{request_id}/matches")
def get_request_matches(request_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    org, _member = require_org(db, auth)
    req = get_owned_request_else_404(db, org.id, request_id)
    if req.status == RequestStatus.DRAFT:
        raise ConflictError("Publish the request to see recommended vendors", code="REQUEST_NOT_PUBLISHED")
    request_service.refresh_matches(db, req.id)
    db.refresh(req)
    matches = _stored_matches(db, req)
    return {
        "items": matches,
        "total": len(matches),
        "score_version": matches[0]["score_version"] if matches else "matching-v1.0",
        "disclaimer": "Recommended matches are decision support only and never guarantee vendor suitability.",
    }


@router.get("/{request_id}/quotes")
def list_request_quotes(request_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    org, _member = require_org(db, auth, "quotation.view")
    req = get_owned_request_else_404(db, org.id, request_id)
    quotes = list(
        db.execute(
            select(Quotation).where(Quotation.request_id == req.id).order_by(Quotation.submitted_at.asc())
        ).scalars()
    )
    pending_by_quote = {
        row[0]: int(row[1])
        for row in db.execute(
            select(Negotiation.quotation_id, func.count(Negotiation.id))
            .where(Negotiation.request_id == req.id)
            .group_by(Negotiation.quotation_id)
        ).all()
    }
    items = []
    for q in quotes:
        payload = quotation_dict(db, q)
        payload["has_negotiation"] = pending_by_quote.get(q.id, 0) > 0
        items.append(payload)
    items.sort(key=lambda item: (item["status"] == "withdrawn", item["total_amount"] or 0))
    return {
        "items": items,
        "total": len(items),
        "awarded_quotation_id": str(req.awarded_quotation_id) if req.awarded_quotation_id else None,
        "request_status": req.status.value,
        "can_award": req.status.value in {"open", "under_review", "expired"},
    }


@router.get("/{request_id}/bid-insights")
def get_bid_insights(request_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    """Deterministic negotiation intelligence built only from bids on this request."""
    org, _member = require_org(db, auth, "quotation.compare")
    req = get_owned_request_else_404(db, org.id, request_id)
    return bidding_service.build_bid_insights(db, req)


@router.get("/{request_id}/comparison")
def compare_request_quotes(request_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    org, _member = require_org(db, auth, "quotation.compare")
    req = get_owned_request_else_404(db, org.id, request_id)
    quotes = list(
        db.execute(
            select(Quotation).where(Quotation.request_id == req.id).order_by(Quotation.submitted_at.asc())
        ).scalars()
    )
    specs = list(
        db.execute(
            select(RequestSpecification)
            .where(RequestSpecification.request_id == req.id)
            .order_by(RequestSpecification.display_order.asc())
        ).scalars()
    )
    result = ai_service.build_quotation_comparison(db, req, quotes, specs)
    meta = result.get("ai") or {}
    output = {
        "request_id": str(req.id),
        "summary": result["summary"],
        "narrative": result["narrative"],
        "quotes": result["quotes"],
    }
    session = ai_service.record_ai_session(
        db,
        agent=AIAgent.QUOTATION_ANALYSIS,
        user_id=auth.user.id,
        organisation_id=org.id,
        vendor_id=None,
        provider=str(meta.get("provider", "rules")),
        model=str(meta.get("model", "onvora-comparison-v1")),
        input_hash=hashlib.sha256(json.dumps(output["summary"], sort_keys=True, default=str).encode()).hexdigest(),
        output={"summary": output["summary"], "narrative": output["narrative"]},
        status=AIStatus.FALLBACK if meta.get("fallback") else AIStatus.SUCCESS,
    )
    db.commit()
    result["session_id"] = str(session.id)
    result["request_id"] = str(req.id)
    return result


@router.get("/{request_id}/quotes/{quotation_id}/versions")
def get_quote_versions(
    request_id: uuid.UUID, quotation_id: uuid.UUID, auth: CurrentAuth, db: DbSession
) -> dict[str, Any]:
    org, _member = require_org(db, auth, "quotation.view")
    req = get_owned_request_else_404(db, org.id, request_id)
    quote = db.get(Quotation, quotation_id)
    if not quote or quote.request_id != req.id:
        raise NotFoundError("Quotation not found")
    from app.models.quotation import QuotationVersion

    versions = list(
        db.execute(
            select(QuotationVersion)
            .where(QuotationVersion.quotation_id == quote.id)
            .order_by(QuotationVersion.version_number.desc())
        ).scalars()
    )
    return {
        "quotation_id": str(quote.id),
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


# --------------------------------------------------------------------------- award
@router.post("/{request_id}/award")
def award_request(request_id: uuid.UUID, data: AwardIn, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    req, po, contract = award_service.award_request(db, auth, request_id, data)
    return {
        "request": request_detail(db, req),
        "purchase_order": po_dict(db, po),
        "contract": contract_dict(db, contract),
    }
