"""Procurement request lifecycle, discovery and invitation services."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.clock import utcnow
from app.core.errors import ConflictError, NotFoundError, ValidationError
from app.core.refs import generate_reference
from app.models.core import Category
from app.models.enums import (
    BiddingMode,
    BudgetVisibility,
    InvitationStatusForVendor,
    NotificationType,
    ProcurementKind,
    RequestStatus,
    RequestType,
    RequestVisibility,
    SpecSource,
    Urgency,
)
from app.models.quotation import Quotation
from app.models.request import (
    ProcurementRequest,
    RequestAttachment,
    RequestInvitation,
    RequestSpecification,
    VendorMatch,
)
from app.models.vendor import Vendor, VendorCategory, VendorServiceLocation
from app.schemas.procurement import RequestCreate, RequestInviteIn, RequestUpdate
from app.services.access import AuthContext, get_owned_request_else_404, require_org, require_vendor
from app.services.audit import log_audit
from app.services.matching import compute_and_store_matches, evaluate_request_for_vendor
from app.services.notifications import notify_vendor_members

ACTIVE_QUOTE_STATUSES = {"submitted", "clarification_requested", "revised"}
HIDDEN_QUOTE_STATUSES = {"withdrawn", "not_selected"}


# --------------------------------------------------------------------------- generic helpers
def paginated(db: Session, stmt, *, page: int, page_size: int) -> tuple[list[Any], int, int, int]:
    page = max(int(page), 1)
    page_size = min(max(int(page_size), 1), 100)
    total = int(db.execute(select(func.count()).select_from(stmt.order_by(None).subquery())).scalar_one())
    rows = list(db.execute(stmt.offset((page - 1) * page_size).limit(page_size)).scalars())
    return rows, total, page, page_size


def expire_overdue_requests(db: Session) -> int:
    """Mark open requests whose quotation deadline has passed as EXPIRED."""
    now = utcnow()
    rows = list(
        db.execute(
            select(ProcurementRequest).where(
                ProcurementRequest.status == RequestStatus.OPEN, ProcurementRequest.quotation_deadline < now
            )
        ).scalars()
    )
    for req in rows:
        req.status = RequestStatus.EXPIRED
        req.closed_at = req.closed_at or now
    if rows:
        db.commit()
    return len(rows)


def _spec_replace(db: Session, req: ProcurementRequest, specs: list[Any]) -> None:
    db.execute(RequestSpecification.__table__.delete().where(RequestSpecification.request_id == req.id))
    rows = []
    for index, spec in enumerate(specs):
        source = SpecSource(spec.source) if spec.source in {s.value for s in SpecSource} else SpecSource.BUYER
        db.add(
            RequestSpecification(
                request_id=req.id,
                name=spec.name.strip(),
                value=spec.value.strip() if isinstance(spec.value, str) else spec.value,
                unit=spec.unit,
                is_required=spec.is_required,
                source=source,
                display_order=index,
            )
        )
        rows.append(
            {
                "name": spec.name.strip(),
                "value": spec.value,
                "unit": spec.unit,
                "is_required": spec.is_required,
                "source": source.value,
            }
        )
    req.technical_specifications = {"items": rows}


def _validate_request_dates(data: Any, *, now=None) -> None:
    now = now or utcnow()
    if data.quotation_deadline is not None and data.quotation_deadline <= now:
        raise ValidationError("Quotation deadline must be in the future", code="INVALID_DEADLINE")
    if getattr(data, "required_by_date", None) is not None and data.required_by_date < now.date():
        raise ValidationError("Required-by date cannot be in the past", code="INVALID_REQUIRED_BY_DATE")
    if (
        getattr(data, "budget_min", None) is not None
        and getattr(data, "budget_max", None) is not None
        and data.budget_min > data.budget_max
    ):
        raise ValidationError("budget_min cannot be greater than budget_max")


def _unique_reference(db: Session, prefix: str) -> str:
    for _ in range(10):
        code = generate_reference(prefix, 8)
        if not db.execute(select(ProcurementRequest.id).where(ProcurementRequest.reference_code == code)).first():
            return code
    raise RuntimeError("Could not allocate a unique reference")


def _get_category(db: Session, category_id: uuid.UUID) -> Category:
    category = db.get(Category, category_id)
    if not category or not category.is_active:
        raise ValidationError("Selected category is invalid or inactive", code="INVALID_CATEGORY")
    return category


def create_request(db: Session, auth: AuthContext, data: RequestCreate, *, commit: bool = True) -> ProcurementRequest:
    org, _member = require_org(db, auth, "request.create")
    _get_category(db, data.category_id)
    _validate_request_dates(data)
    ai_session_id = data.ai_session_id
    if ai_session_id is not None:
        from app.models.comms import AIAgentSession

        session_row = db.get(AIAgentSession, ai_session_id)
        if not session_row or session_row.user_id != auth.user.id:
            ai_session_id = None
    req = ProcurementRequest(
        reference_code=_unique_reference(db, "REQ"),
        organisation_id=org.id,
        created_by=auth.user.id,
        title=data.title.strip(),
        request_type=RequestType(data.request_type),
        procurement_kind=ProcurementKind(data.procurement_kind),
        category_id=data.category_id,
        description=data.description.strip(),
        original_brief=(data.original_brief or data.description).strip(),
        ai_interpretation=data.ai_interpretation,
        ai_assisted=data.ai_assisted,
        ai_session_id=ai_session_id,
        quantity=data.quantity,
        unit=data.unit.strip(),
        technical_specifications={"items": []},
        quality_standards=data.quality_standards,
        budget_min=data.budget_min if data.budget_visibility != "hidden" else None,
        budget_max=data.budget_max if data.budget_visibility != "hidden" else None,
        currency=data.currency,
        budget_visibility=BudgetVisibility(data.budget_visibility),
        delivery_location_city=data.delivery_location_city.strip().title(),
        delivery_location_state=data.delivery_location_state,
        delivery_location_state_code="",
        delivery_location_pincode=data.delivery_location_pincode,
        required_by_date=data.required_by_date,
        delivery_days=data.delivery_days,
        warranty_required=data.warranty_required,
        installation_required=data.installation_required,
        installation_notes=data.installation_notes,
        payment_terms=data.payment_terms,
        quotation_deadline=data.quotation_deadline,
        visibility=RequestVisibility(data.visibility),
        bidding_mode=BiddingMode(data.bidding_mode),
        urgency=Urgency(data.urgency),
        recurring=data.recurring,
        recurrence_rule=data.recurrence_rule,
        status=RequestStatus.DRAFT,
    )
    from app.core.validators import normalize_state

    normalized = normalize_state(data.delivery_location_state)
    if not normalized:
        raise ValidationError("Select a valid Indian state or union territory")
    req.delivery_location_state, req.delivery_location_state_code = normalized
    db.add(req)
    db.flush()
    _spec_replace(db, req, data.specs or [])
    log_audit(
        db,
        action="request.created",
        entity_type="procurement_request",
        entity_id=req.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        meta={"reference_code": req.reference_code, "title": req.title},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    if commit:
        db.commit()
        db.refresh(req)
    else:
        db.flush()
    return req


def update_request(db: Session, auth: AuthContext, request_id: uuid.UUID, data: RequestUpdate) -> ProcurementRequest:
    org, _member = require_org(db, auth, "request.edit")
    req = get_owned_request_else_404(db, org.id, request_id)
    if req.status != RequestStatus.DRAFT:
        raise ConflictError(
            "Only draft requests can be edited. Published requests are locked.", code="REQUEST_NOT_EDITABLE"
        )
    fields = data.model_dump(exclude_unset=True, exclude={"specs"})
    if "category_id" in fields and fields["category_id"] is not None:
        _get_category(db, fields["category_id"])
    if "budget_visibility" in fields and fields["budget_visibility"] == "hidden":
        req.budget_min = None
        req.budget_max = None
    new_min = fields.get("budget_min", req.budget_min)
    new_max = fields.get("budget_max", req.budget_max)
    if new_min is not None and new_max is not None and new_min > new_max:
        raise ValidationError("budget_min cannot be greater than budget_max")
    if (
        "quotation_deadline" in fields
        and fields["quotation_deadline"] is not None
        and fields["quotation_deadline"] <= utcnow()
    ):
        raise ValidationError("Quotation deadline must be in the future", code="INVALID_DEADLINE")
    if fields.get("required_by_date") is not None and fields["required_by_date"] < utcnow().date():
        raise ValidationError("Required-by date cannot be in the past", code="INVALID_REQUIRED_BY_DATE")
    for key, value in fields.items():
        if value is None and key not in {
            "budget_min",
            "budget_max",
            "delivery_location_pincode",
            "required_by_date",
            "delivery_days",
            "warranty_required",
            "installation_notes",
            "payment_terms",
            "recurrence_rule",
            "quality_standards",
        }:
            continue
        if key == "delivery_location_state":
            from app.core.validators import normalize_state

            normalized = normalize_state(value)
            if not normalized:
                raise ValidationError("Select a valid Indian state or union territory")
            req.delivery_location_state, req.delivery_location_state_code = normalized
            continue
        if key == "request_type" and value is not None:
            value = RequestType(value)
        elif key == "procurement_kind" and value is not None:
            value = ProcurementKind(value)
        elif key == "budget_visibility" and value is not None:
            value = BudgetVisibility(value)
        elif key == "visibility" and value is not None:
            value = RequestVisibility(value)
        elif key == "bidding_mode" and value is not None:
            value = BiddingMode(value)
        elif key == "urgency" and value is not None:
            value = Urgency(value)
        if key in {"title", "description", "unit", "delivery_location_city"} and isinstance(value, str):
            value = value.strip()
            if key == "delivery_location_city":
                value = value.title()
        setattr(req, key, value)
    if req.budget_visibility.value == "hidden":
        req.budget_min = None
        req.budget_max = None
    if "specs" in data.model_fields_set and data.specs is not None:
        _spec_replace(db, req, data.specs)
    log_audit(
        db,
        action="request.updated",
        entity_type="procurement_request",
        entity_id=req.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        meta={"fields": sorted(fields.keys()) + (["specs"] if data.specs is not None else [])},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(req)
    return req


def delete_draft_request(db: Session, auth: AuthContext, request_id: uuid.UUID) -> None:
    org, _member = require_org(db, auth, "request.edit")
    req = get_owned_request_else_404(db, org.id, request_id)
    if req.status != RequestStatus.DRAFT:
        raise ConflictError("Only draft requests can be deleted", code="REQUEST_NOT_DELETABLE")
    log_audit(
        db,
        action="request.draft_deleted",
        entity_type="procurement_request",
        entity_id=req.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        meta={"reference_code": req.reference_code},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.delete(req)
    db.commit()


def publish_request(db: Session, auth: AuthContext, request_id: uuid.UUID, *, confirmed: bool) -> ProcurementRequest:
    org, _member = require_org(db, auth, "request.publish")
    req = get_owned_request_else_404(db, org.id, request_id)
    if req.status != RequestStatus.DRAFT:
        raise ConflictError("This request has already been published", code="REQUEST_ALREADY_PUBLISHED")
    if not confirmed:
        raise ValidationError("Please confirm the requirement details before publishing", code="CONFIRMATION_REQUIRED")
    if req.quotation_deadline <= utcnow():
        raise ValidationError(
            "Quotation deadline has passed. Edit the draft to set a future deadline.", code="INVALID_DEADLINE"
        )
    _get_category(db, req.category_id)
    now = utcnow()
    req.status = RequestStatus.OPEN
    req.confirmed_at = now
    req.published_at = now
    compute_and_store_matches(db, req, persist=True)
    invitations = list(db.execute(select(RequestInvitation).where(RequestInvitation.request_id == req.id)).scalars())
    for invitation in invitations:
        if invitation.status != InvitationStatusForVendor.WITHDRAWN:
            notify_vendor_members(
                db,
                invitation.vendor_id,
                type=NotificationType.INVITATION,
                title="You are invited to quote",
                body=f'"{req.title}" ({req.reference_code}) is inviting quotations. Deadline: {req.quotation_deadline.strftime("%d %b %Y, %H:%M UTC")}.',
                link=f"/vendor/opportunities/{req.id}",
                entity_type="procurement_request",
                entity_id=req.id,
            )
    log_audit(
        db,
        action="request.published",
        entity_type="procurement_request",
        entity_id=req.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        meta={"reference_code": req.reference_code, "invited_vendors": len(invitations)},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(req)
    return req


def close_request(db: Session, auth: AuthContext, request_id: uuid.UUID) -> ProcurementRequest:
    org, _member = require_org(db, auth, "request.close")
    req = get_owned_request_else_404(db, org.id, request_id)
    if req.status != RequestStatus.OPEN:
        raise ConflictError("Only open requests can be closed for new quotations", code="REQUEST_NOT_OPEN")
    now = utcnow()
    req.status = RequestStatus.UNDER_REVIEW
    req.closed_at = now
    quoted_vendor_ids = list(
        db.execute(
            select(Quotation.vendor_id).where(
                Quotation.request_id == req.id, Quotation.status.in_(ACTIVE_QUOTE_STATUSES)
            )
        ).scalars()
    )
    for vendor_id in quoted_vendor_ids:
        notify_vendor_members(
            db,
            vendor_id,
            type=NotificationType.SYSTEM,
            title="Quotation period closed",
            body=f'"{req.title}" ({req.reference_code}) is no longer accepting new quotations. Your submitted quotation remains valid for evaluation.',
            link=f"/vendor/opportunities/{req.id}",
            entity_type="procurement_request",
            entity_id=req.id,
        )
    log_audit(
        db,
        action="request.closed",
        entity_type="procurement_request",
        entity_id=req.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        meta={"reference_code": req.reference_code},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(req)
    return req


def cancel_request(db: Session, auth: AuthContext, request_id: uuid.UUID, reason: str) -> ProcurementRequest:
    org, _member = require_org(db, auth, "request.cancel")
    req = get_owned_request_else_404(db, org.id, request_id)
    if req.status not in {RequestStatus.DRAFT, RequestStatus.OPEN, RequestStatus.UNDER_REVIEW, RequestStatus.EXPIRED}:
        raise ConflictError("This request can no longer be cancelled", code="REQUEST_NOT_CANCELLABLE")
    now = utcnow()
    req.status = RequestStatus.CANCELLED
    req.cancelled_at = now
    req.closed_at = req.closed_at or now
    req.cancelled_reason = reason.strip()
    invited_ids = set(
        db.execute(select(RequestInvitation.vendor_id).where(RequestInvitation.request_id == req.id)).scalars()
    )
    quoted_ids = set(db.execute(select(Quotation.vendor_id).where(Quotation.request_id == req.id)).scalars())
    for vendor_id in invited_ids | quoted_ids:
        notify_vendor_members(
            db,
            vendor_id,
            type=NotificationType.SYSTEM,
            title="Request cancelled",
            body=f'"{req.title}" ({req.reference_code}) has been cancelled by the buyer.',
            link=f"/vendor/opportunities/{req.id}",
            entity_type="procurement_request",
            entity_id=req.id,
        )
    log_audit(
        db,
        action="request.cancelled",
        entity_type="procurement_request",
        entity_id=req.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        meta={"reference_code": req.reference_code, "reason": reason},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(req)
    return req


def invite_vendors(
    db: Session, auth: AuthContext, request_id: uuid.UUID, data: RequestInviteIn
) -> list[RequestInvitation]:
    org, _member = require_org(db, auth, "request.invite")
    req = get_owned_request_else_404(db, org.id, request_id)
    if req.status in {RequestStatus.AWARDED, RequestStatus.CANCELLED}:
        raise ConflictError("Cannot invite vendors to a closed request", code="REQUEST_CLOSED")
    vendors = list(
        db.execute(select(Vendor).where(Vendor.id.in_(data.vendor_ids), Vendor.is_active.is_(True))).scalars()
    )
    if len(vendors) != len(set(data.vendor_ids)):
        raise ValidationError("One or more selected vendors are invalid", code="INVALID_VENDOR")
    existing = {
        inv.vendor_id: inv
        for inv in db.execute(select(RequestInvitation).where(RequestInvitation.request_id == req.id)).scalars()
    }
    created: list[RequestInvitation] = []
    for vendor in vendors:
        inv = existing.get(vendor.id)
        if inv:
            if inv.status == InvitationStatusForVendor.WITHDRAWN:
                inv.status = InvitationStatusForVendor.INVITED
                inv.message = data.message
                inv.invited_by = auth.user.id
                inv.responded_at = None
                created.append(inv)
            continue
        inv = RequestInvitation(
            request_id=req.id,
            vendor_id=vendor.id,
            invited_by=auth.user.id,
            status=InvitationStatusForVendor.INVITED,
            message=data.message,
        )
        db.add(inv)
        created.append(inv)
        if req.status == RequestStatus.OPEN:
            notify_vendor_members(
                db,
                vendor.id,
                type=NotificationType.INVITATION,
                title="You are invited to quote",
                body=f'"{req.title}" ({req.reference_code}) is inviting quotations. Deadline: {req.quotation_deadline.strftime("%d %b %Y, %H:%M UTC")}.',
                link=f"/vendor/opportunities/{req.id}",
                entity_type="procurement_request",
                entity_id=req.id,
            )
    db.flush()
    log_audit(
        db,
        action="request.vendors_invited",
        entity_type="procurement_request",
        entity_id=req.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        meta={"vendor_ids": [str(v.id) for v in vendors], "new_invitations": len(created)},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    return created


def respond_to_invitation(db: Session, auth: AuthContext, request_id: uuid.UUID, *, accept: bool) -> RequestInvitation:
    vendor, _member = require_vendor(db, auth, "opportunity.view")
    invitation = db.execute(
        select(RequestInvitation).where(
            RequestInvitation.request_id == request_id, RequestInvitation.vendor_id == vendor.id
        )
    ).scalar_one_or_none()
    if not invitation:
        raise NotFoundError("Invitation not found")
    if invitation.status in {InvitationStatusForVendor.WITHDRAWN}:
        raise ConflictError("This invitation was withdrawn by the buyer", code="INVITATION_WITHDRAWN")
    if invitation.status not in {InvitationStatusForVendor.INVITED, InvitationStatusForVendor.VIEWED}:
        raise ConflictError(
            "This invitation has already been responded to", code="INVITATION_ALREADY_RESPONDED"
        )
    invitation.status = InvitationStatusForVendor.ACCEPTED if accept else InvitationStatusForVendor.DECLINED
    invitation.responded_at = utcnow()
    log_audit(
        db,
        action="request.invitation_responded",
        entity_type="request_invitation",
        entity_id=invitation.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        vendor_id=vendor.id,
        organisation_id=(
            db.get(ProcurementRequest, request_id).organisation_id if db.get(ProcurementRequest, request_id) else None
        ),
        meta={"request_id": str(request_id), "response": invitation.status.value},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(invitation)
    return invitation


# --------------------------------------------------------------------------- visibility helpers
def vendor_invitation_map(db: Session, vendor_id: uuid.UUID) -> dict[uuid.UUID, RequestInvitation]:
    return {
        inv.request_id: inv
        for inv in db.execute(select(RequestInvitation).where(RequestInvitation.vendor_id == vendor_id)).scalars()
    }


def vendor_category_ids(db: Session, vendor_id: uuid.UUID) -> set[uuid.UUID]:
    return set(db.execute(select(VendorCategory.category_id).where(VendorCategory.vendor_id == vendor_id)).scalars())


def _invitation_active(invitation: RequestInvitation | None) -> bool:
    return invitation is not None and invitation.status not in {
        InvitationStatusForVendor.DECLINED,
        InvitationStatusForVendor.WITHDRAWN,
    }


def vendor_can_view_request(
    req: ProcurementRequest,
    *,
    vendor_id: uuid.UUID,
    category_ids: set[uuid.UUID],
    invitation: RequestInvitation | None,
) -> bool:
    if req.status == RequestStatus.DRAFT:
        return False
    invited = invitation is not None and invitation.status != InvitationStatusForVendor.WITHDRAWN
    if req.status == RequestStatus.CANCELLED:
        return invited or req.visibility == RequestVisibility.PUBLIC
    if req.visibility == RequestVisibility.PRIVATE:
        return _invitation_active(invitation)
    if req.visibility == RequestVisibility.CATEGORY:
        return req.category_id in category_ids or _invitation_active(invitation)
    return True


def list_visible_opportunities(
    db: Session, vendor_id: uuid.UUID, *, include_non_open: bool = False
) -> list[tuple[ProcurementRequest, RequestInvitation | None]]:
    expire_overdue_requests(db)
    cats = vendor_category_ids(db, vendor_id)
    invites = vendor_invitation_map(db, vendor_id)
    stmt = select(ProcurementRequest).order_by(
        ProcurementRequest.published_at.desc().nullslast(), ProcurementRequest.created_at.desc()
    )
    if include_non_open:
        stmt = stmt.where(ProcurementRequest.status != RequestStatus.DRAFT)
    else:
        stmt = stmt.where(ProcurementRequest.status == RequestStatus.OPEN)
    rows = list(db.execute(stmt.limit(500)).scalars())
    result = []
    for req in rows:
        inv = invites.get(req.id)
        if include_non_open:
            visible = vendor_can_view_request(req, vendor_id=vendor_id, category_ids=cats, invitation=inv)
        else:
            visible = req.visibility != RequestVisibility.PRIVATE or (
                inv is not None
                and inv.status not in {InvitationStatusForVendor.DECLINED, InvitationStatusForVendor.WITHDRAWN}
            )
            if req.visibility == RequestVisibility.CATEGORY and req.category_id not in cats:
                visible = inv is not None and inv.status not in {
                    InvitationStatusForVendor.DECLINED,
                    InvitationStatusForVendor.WITHDRAWN,
                }
        if visible:
            result.append((req, inv))
    return result


def list_org_matches(db: Session, req: ProcurementRequest, *, limit: int = 40) -> list[tuple[VendorMatch, Vendor]]:
    rows = db.execute(
        select(VendorMatch, Vendor)
        .join(Vendor, Vendor.id == VendorMatch.vendor_id)
        .where(VendorMatch.request_id == req.id, Vendor.is_active.is_(True))
        .order_by(VendorMatch.score.desc(), Vendor.display_name.asc())
        .limit(limit)
    ).all()
    return [(row[0], row[1]) for row in rows]


def refresh_matches(db: Session, request_id: uuid.UUID) -> None:
    req = db.get(ProcurementRequest, request_id)
    if not req:
        return
    compute_and_store_matches(db, req, persist=True)
    db.commit()


def get_vendor_opportunity(db: Session, vendor_id: uuid.UUID, request_id: uuid.UUID) -> dict[str, Any]:
    """Return opportunity + my quotation + invitation + match. Marks invitation viewed."""
    expire_overdue_requests(db)
    req = db.get(ProcurementRequest, request_id)
    if not req:
        raise NotFoundError("Opportunity not found")
    cats = vendor_category_ids(db, vendor_id)
    invites = vendor_invitation_map(db, vendor_id)
    inv = invites.get(req.id)
    if not vendor_can_view_request(req, vendor_id=vendor_id, category_ids=cats, invitation=inv):
        raise NotFoundError("Opportunity not found")
    if inv and inv.status == InvitationStatusForVendor.INVITED:
        inv.status = InvitationStatusForVendor.VIEWED
        db.commit()
        db.refresh(inv)
    specs = list(
        db.execute(
            select(RequestSpecification)
            .where(RequestSpecification.request_id == req.id)
            .order_by(RequestSpecification.display_order.asc())
        ).scalars()
    )
    quote = db.execute(
        select(Quotation).where(Quotation.request_id == req.id, Quotation.vendor_id == vendor_id)
    ).scalar_one_or_none()
    match = None
    if req.status == RequestStatus.OPEN:
        match = evaluate_request_for_vendor(db, req, vendor_id, specs=specs)
    attachments = [
        link.document_id
        for link in db.execute(select(RequestAttachment).where(RequestAttachment.request_id == req.id)).scalars()
    ]
    from app.models.core import Category

    category = db.get(Category, req.category_id)
    return {
        "request": req,
        "category": category,
        "specs": specs,
        "quote": quote,
        "invitation": inv,
        "match": match,
        "attachment_ids": attachments,
        "vendor_categories": cats,
    }


def vendor_top_matches(db: Session, request: ProcurementRequest, *, limit: int = 6) -> list[dict[str, Any]]:
    """Top-scoring active vendors for a buyer request, with an explicit data-completeness caveat."""
    return compute_and_store_matches(db, request, persist=False)[:limit]


def site_wide_vendor_locations_summary(db: Session) -> list[dict[str, Any]]:
    rows = db.execute(
        select(
            VendorServiceLocation.state,
            VendorServiceLocation.state_code,
            func.count(func.distinct(VendorServiceLocation.vendor_id)),
        )
        .group_by(VendorServiceLocation.state, VendorServiceLocation.state_code)
        .order_by(func.count(func.distinct(VendorServiceLocation.vendor_id)).desc())
    ).all()
    return [{"state": r[0], "state_code": r[1], "vendor_count": int(r[2])} for r in rows]
