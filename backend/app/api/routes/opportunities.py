"""Vendor opportunities: discovery, invitation response and quotation submission."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Header, Query
from sqlalchemy import select

from app.api.deps import CurrentAuth, DbSession
from app.core.clock import utcnow
from app.models.core import Organisation
from app.models.files import Document
from app.models.quotation import Quotation
from app.models.request import ProcurementRequest
from app.schemas.procurement import QuotationCreate
from app.services import quotations as quotation_service
from app.services import requests as request_service
from app.services.access import require_vendor
from app.services.idempotency import run_idempotent
from app.services.serializers import (
    attachment_dict,
    iso,
    quotation_dict,
    request_summary_dict,
    spec_dict,
)

router = APIRouter(prefix="/opportunities", tags=["opportunities"])


def _match_summary(match: dict[str, Any] | None) -> dict[str, Any] | None:
    if not match:
        return None
    return {
        "score": match["score"],
        "score_version": match["score_version"],
        "data_completeness": match["data_completeness"],
        "breakdown": match["breakdown"],
        "matched_criteria": match["matched_criteria"],
        "partial_criteria": match.get("partial_criteria", []),
        "unsatisfied_criteria": match["unsatisfied_criteria"],
        "unknown_criteria": match["unknown_criteria"],
        "completeness_note": match.get("completeness_note"),
        "disclaimer": match.get("disclaimer"),
    }


def _quote_brief(quote: Quotation | None) -> dict[str, Any] | None:
    if not quote:
        return None
    return {
        "id": str(quote.id),
        "status": quote.status.value,
        "version_number": quote.version_number,
        "currency": quote.currency,
        "total_amount": float(quote.total_amount),
        "delivery_days": quote.delivery_days,
        "submitted_at": iso(quote.submitted_at),
        "revised_at": iso(quote.revised_at),
    }


def _opportunity_public_summary(db, req: ProcurementRequest, *, quote_count: int | None = None) -> dict[str, Any]:
    payload = request_summary_dict(db, req, quote_count=quote_count if quote_count is not None else 0)
    payload["quote_count"] = quote_count  # vendors never see how many competitors quoted
    return payload


@router.get("")
def list_opportunities(
    auth: CurrentAuth,
    db: DbSession,
    include_closed: bool = False,
    q: str | None = Query(default=None, max_length=120),
    category_id: uuid.UUID | None = None,
    sort: str = Query(default="match", pattern="^(match|deadline|recent)$"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
) -> dict[str, Any]:
    vendor, _member = require_vendor(db, auth, "opportunity.view")
    rows = request_service.list_visible_opportunities(db, vendor.id, include_non_open=include_closed)
    quotes = {
        quote.request_id: quote
        for quote in db.execute(select(Quotation).where(Quotation.vendor_id == vendor.id)).scalars()
    }
    now = utcnow()
    items: list[dict[str, Any]] = []
    for req, invitation in rows:
        quote = quotes.get(req.id)
        match = None
        if req.status.value == "open":
            raw_match = request_service.evaluate_request_for_vendor(db, req, vendor.id)
            match = _match_summary(raw_match)
        summary = _opportunity_public_summary(db, req)
        summary.update(
            {
                "match": match,
                "invitation": (
                    {
                        "id": str(invitation.id),
                        "status": invitation.status.value,
                        "message": invitation.message,
                        "created_at": iso(invitation.created_at),
                    }
                    if invitation
                    else None
                ),
                "my_quote": _quote_brief(quote),
                "deadline_passed": req.quotation_deadline <= now,
                "can_quote": (
                    req.status.value == "open"
                    and req.quotation_deadline > now
                    and (quote is None or quote.status.value == "withdrawn")
                ),
            }
        )
        items.append(summary)

    counts = {
        "open_total": sum(1 for i in items if i["status"] == "open"),
        "invited_pending": sum(
            1 for i in items if i.get("invitation") and i["invitation"]["status"] in {"invited", "viewed"}
        ),
        "high_match": sum(1 for i in items if i.get("match") and i["match"]["score"] >= 70),
        "quoted": sum(
            1
            for i in items
            if i.get("my_quote") and i["my_quote"]["status"] in {"submitted", "revised", "clarification_requested"}
        ),
    }

    if q:
        needle = q.strip().lower()
        items = [
            i
            for i in items
            if needle in (i["title"] or "").lower()
            or needle in (i["reference_code"] or "").lower()
            or needle in (i["description"] or "").lower()
        ]
    if category_id:
        items = [i for i in items if i["category"] and i["category"]["id"] == str(category_id)]
    if sort == "deadline":
        items.sort(key=lambda i: i["quotation_deadline"] or "")
    elif sort == "recent":
        items.sort(key=lambda i: i["published_at"] or i["created_at"] or "", reverse=True)
    else:
        items.sort(
            key=lambda i: (
                -(i["match"]["score"] if i.get("match") else -1),
                i["quotation_deadline"] or "",
            )
        )
    total = len(items)
    start = (page - 1) * page_size
    paged = items[start : start + page_size]
    return {"items": paged, "total": total, "page": page, "page_size": page_size, "counts": counts}


@router.get("/{request_id}")
def get_opportunity(request_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    vendor, _member = require_vendor(db, auth, "opportunity.view")
    data = request_service.get_vendor_opportunity(db, vendor.id, request_id)
    req: ProcurementRequest = data["request"]
    org = db.get(Organisation, req.organisation_id)
    now = utcnow()
    summary = request_summary_dict(db, req, quote_count=0)
    summary["quote_count"] = None
    if org:
        summary["organisation"] = {"id": str(org.id), "name": org.name, "city": org.city, "state": org.state}
    attachments = (
        [
            attachment_dict(doc)
            for doc in db.execute(select(Document).where(Document.id.in_(data["attachment_ids"]))).scalars()
        ]
        if data["attachment_ids"]
        else []
    )
    quote: Quotation | None = data["quote"]
    invitation = data["invitation"]
    raw_match = data["match"]
    match = None
    if raw_match:
        match = {
            "score": raw_match["score"],
            "score_version": raw_match["score_version"],
            "data_completeness": raw_match["data_completeness"],
            "breakdown": raw_match["breakdown"],
            "matched_criteria": raw_match["matched_criteria"],
            "partial_criteria": raw_match.get("partial_criteria", []),
            "unsatisfied_criteria": raw_match["unsatisfied_criteria"],
            "unknown_criteria": raw_match["unknown_criteria"],
            "completeness_note": raw_match.get("completeness_note"),
            "disclaimer": raw_match.get("disclaimer"),
        }
    quote_payload = None
    if quote:
        quote_payload = quotation_dict(db, quote, include_vendor=False)
        quote_payload["attachments"] = _quote_attachments(db, quote.id)
    deadline_passed = req.quotation_deadline <= now
    return {
        "request": summary,
        "specs": [spec_dict(s) for s in data["specs"]],
        "attachments": attachments,
        "invitation": (
            {
                "id": str(invitation.id),
                "status": invitation.status.value,
                "message": invitation.message,
                "created_at": iso(invitation.created_at),
            }
            if invitation
            else None
        ),
        "my_quote": quote_payload,
        "match": match,
        "deadline_passed": deadline_passed,
        "can_quote": (
            req.status.value == "open" and not deadline_passed and (quote is None or quote.status.value == "withdrawn")
        ),
        "can_revise": (
            req.status.value == "open"
            and not deadline_passed
            and quote is not None
            and quote.status.value in {"submitted", "clarification_requested", "revised"}
        ),
    }


def _quote_attachments(db, quotation_id: uuid.UUID) -> list[dict[str, Any]]:
    from app.models.quotation import QuotationAttachment

    docs = db.execute(
        select(Document)
        .join(QuotationAttachment, QuotationAttachment.document_id == Document.id)
        .where(QuotationAttachment.quotation_id == quotation_id)
        .order_by(QuotationAttachment.created_at.asc())
    ).scalars()
    return [attachment_dict(doc) for doc in docs]


@router.post("/{request_id}/invitation/accept")
def accept_invitation(request_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    inv = request_service.respond_to_invitation(db, auth, request_id, accept=True)
    return {"id": str(inv.id), "status": inv.status.value}


@router.post("/{request_id}/invitation/decline")
def decline_invitation(request_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    inv = request_service.respond_to_invitation(db, auth, request_id, accept=False)
    return {"id": str(inv.id), "status": inv.status.value}


@router.post("/{request_id}/quotes", status_code=201)
def submit_quote(
    request_id: uuid.UUID,
    data: QuotationCreate,
    auth: CurrentAuth,
    db: DbSession,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> dict[str, Any]:
    require_vendor(db, auth, "quotation.submit")

    def _run() -> dict[str, Any]:
        quote = quotation_service.create_quotation(db, auth, request_id, data, commit=False)
        return quotation_dict(db, quote)

    body, _status, _replayed = run_idempotent(
        db,
        auth,
        scope=f"quotations.create:{request_id}",
        key=idempotency_key,
        payload=data.model_dump(mode="json"),
        fn=_run,
        status_code=201,
    )
    return body
