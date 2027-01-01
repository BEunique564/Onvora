"""Platform administration: overview metrics, verification review, users, audit, finance, matching weights."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.clock import utcnow
from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from app.models.award import Dispute, Invoice, Payment, PurchaseOrder
from app.models.comms import AuditLog
from app.models.core import Category, MatchingWeightConfig, Organisation, RefreshToken, User
from app.models.enums import (
    AccountType,
    DisputeStatus,
    InvoiceStatus,
    NotificationType,
    PaymentStatus,
    PurchaseOrderStatus,
    QuotationStatus,
    RequestStatus,
    VerificationStatus,
)
from app.models.quotation import Quotation
from app.models.request import ProcurementRequest
from app.models.vendor import Vendor, VendorVerification
from app.schemas.procurement import MatchingWeightsIn, VerificationReviewIn
from app.services.access import AuthContext, require_admin
from app.services.audit import log_audit, verify_audit_chain
from app.services.matching import DEFAULT_WEIGHTS
from app.services.notifications import notify_org_admins, notify_vendor_members
from app.services.requests import paginated
from app.services.serializers import iso, verification_dict


# --------------------------------------------------------------------------- overview
def _count(db: Session, model, *where) -> int:
    stmt = select(func.count()).select_from(model)
    if where:
        stmt = stmt.where(*where)
    return int(db.execute(stmt).scalar_one())


def _sum(db: Session, column, *where) -> float:
    stmt = select(func.coalesce(func.sum(column), 0))
    if where:
        stmt = stmt.where(*where)
    return float(db.execute(stmt).scalar_one())


def admin_overview(db: Session) -> dict[str, Any]:
    now = utcnow()
    days = [(now - timedelta(days=i)).date() for i in range(13, -1, -1)]
    requests_by_day = []
    for day in days:
        start = datetime(day.year, day.month, day.day, tzinfo=UTC)
        end = start + timedelta(days=1)
        requests_by_day.append(
            {
                "date": day.isoformat(),
                "requests": _count(
                    db, ProcurementRequest, ProcurementRequest.created_at >= start, ProcurementRequest.created_at < end
                ),
            }
        )
    recent_audit = list(db.execute(select(AuditLog).order_by(AuditLog.seq.desc()).limit(10)).scalars())
    recent_disputes = list(
        db.execute(
            select(Dispute)
            .where(Dispute.status.in_([DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW]))
            .order_by(Dispute.created_at.desc())
            .limit(5)
        ).scalars()
    )
    pending_verifications = _count(db, VendorVerification, VendorVerification.status == VerificationStatus.PENDING)
    return {
        "generated_at": iso(now),
        "users": {
            "total": _count(db, User),
            "buyers": _count(db, User, User.account_type == AccountType.BUYER),
            "vendors": _count(db, User, User.account_type == AccountType.VENDOR),
            "admins": _count(db, User, User.account_type == AccountType.ADMIN),
            "active": _count(db, User, User.is_active.is_(True)),
            "new_last_7_days": _count(db, User, User.created_at >= now - timedelta(days=7)),
        },
        "organisations": {"total": _count(db, Organisation)},
        "vendors": {
            "total": _count(db, Vendor, Vendor.is_active.is_(True)),
            "verified": _count(db, Vendor, Vendor.verification_status == VerificationStatus.VERIFIED),
            "pending_verification": pending_verifications,
        },
        "requests": {
            "total": _count(db, ProcurementRequest),
            "draft": _count(db, ProcurementRequest, ProcurementRequest.status == RequestStatus.DRAFT),
            "open": _count(db, ProcurementRequest, ProcurementRequest.status == RequestStatus.OPEN),
            "under_review": _count(db, ProcurementRequest, ProcurementRequest.status == RequestStatus.UNDER_REVIEW),
            "awarded": _count(db, ProcurementRequest, ProcurementRequest.status == RequestStatus.AWARDED),
            "cancelled": _count(db, ProcurementRequest, ProcurementRequest.status == RequestStatus.CANCELLED),
            "expired": _count(db, ProcurementRequest, ProcurementRequest.status == RequestStatus.EXPIRED),
        },
        "quotations": {
            "total": _count(db, Quotation),
            "active": _count(
                db,
                Quotation,
                Quotation.status.in_(
                    [QuotationStatus.SUBMITTED, QuotationStatus.CLARIFICATION_REQUESTED, QuotationStatus.REVISED]
                ),
            ),
            "accepted": _count(db, Quotation, Quotation.status == QuotationStatus.ACCEPTED),
        },
        "orders": {
            "total": _count(db, PurchaseOrder),
            "issued": _count(db, PurchaseOrder, PurchaseOrder.status == PurchaseOrderStatus.ISSUED),
            "acknowledged": _count(db, PurchaseOrder, PurchaseOrder.status == PurchaseOrderStatus.ACKNOWLEDGED),
            "completed": _count(db, PurchaseOrder, PurchaseOrder.status == PurchaseOrderStatus.COMPLETED),
            "gross_value_awarded": round(
                _sum(db, PurchaseOrder.total_amount, PurchaseOrder.status != PurchaseOrderStatus.CANCELLED), 2
            ),
        },
        "invoices": {
            "total": _count(db, Invoice, Invoice.status != InvoiceStatus.CANCELLED),
            "invoiced_value": round(_sum(db, Invoice.total_amount, Invoice.status != InvoiceStatus.CANCELLED), 2),
            "payments_confirmed": round(_sum(db, Payment.amount, Payment.status == PaymentStatus.CONFIRMED), 2),
            "payments_recorded_pending": round(_sum(db, Payment.amount, Payment.status == PaymentStatus.RECORDED), 2),
        },
        "disputes": {
            "open": _count(db, Dispute, Dispute.status == DisputeStatus.OPEN),
            "under_review": _count(db, Dispute, Dispute.status == DisputeStatus.UNDER_REVIEW),
            "resolved": _count(db, Dispute, Dispute.status == DisputeStatus.RESOLVED),
            "rejected": _count(db, Dispute, Dispute.status == DisputeStatus.REJECTED),
        },
        "requests_by_day": requests_by_day,
        "recent_audit": [
            {
                "seq": row.seq,
                "action": row.action,
                "entity_type": row.entity_type,
                "entity_id": row.entity_id,
                "actor_role": row.actor_role,
                "occurred_at": iso(row.occurred_at),
            }
            for row in recent_audit
        ],
        "recent_disputes": [
            {
                "id": str(d.id),
                "reference": d.reference,
                "title": d.title,
                "status": d.status.value,
                "category": d.category,
                "created_at": iso(d.created_at),
            }
            for d in recent_disputes
        ],
        "zero_state_note": "All figures are computed from live database records. Zero values mean no such records exist yet.",
    }


# --------------------------------------------------------------------------- verifications
def list_verifications(
    db: Session, *, status_filter: str | None, page: int, page_size: int
) -> tuple[list[dict[str, Any]], int, int, int]:
    stmt = (
        select(VendorVerification, Vendor)
        .join(Vendor, Vendor.id == VendorVerification.vendor_id)
        .order_by(VendorVerification.created_at.desc())
    )
    if status_filter:
        try:
            stmt = stmt.where(VendorVerification.status == VerificationStatus(status_filter))
        except ValueError as exc:
            raise ValidationError("Invalid verification status filter") from exc
    total = int(db.execute(select(func.count()).select_from(stmt.order_by(None).subquery())).scalar_one())
    page = max(int(page), 1)
    page_size = min(max(int(page_size), 1), 100)
    rows = db.execute(stmt.offset((page - 1) * page_size).limit(page_size)).all()
    items = []
    for record, vendor in rows:
        payload = verification_dict(record)
        payload["vendor"] = {
            "id": str(vendor.id),
            "display_name": vendor.display_name,
            "legal_name": vendor.legal_name,
            "verification_status": vendor.verification_status.value,
            "gstin": vendor.gstin,
        }
        items.append(payload)
    return items, total, page, page_size


def review_verification(
    db: Session, auth: AuthContext, verification_id: uuid.UUID, data: VerificationReviewIn
) -> VendorVerification:
    require_admin(auth, "admin.verifications")
    record = db.get(VendorVerification, verification_id)
    if not record:
        raise NotFoundError("Verification submission not found")
    if record.status != VerificationStatus.PENDING:
        raise ConflictError(
            "This verification submission has already been reviewed", code="VERIFICATION_ALREADY_REVIEWED"
        )
    now = utcnow()
    vendor = db.get(Vendor, record.vendor_id)
    if not vendor:
        raise NotFoundError("Vendor not found")
    record.reviewer_id = auth.user.id
    record.reviewed_at = now
    record.outcome_reason = data.reason.strip()
    if data.outcome == "verified":
        expires_at = data.expires_at or (now + timedelta(days=365))
        if expires_at <= now:
            raise ValidationError("Verification expiry must be in the future", code="INVALID_EXPIRY")
        record.status = VerificationStatus.VERIFIED
        record.expires_at = expires_at
        vendor.verification_status = VerificationStatus.VERIFIED
        vendor.verified_at = now
        vendor.verification_expires_at = expires_at
        notify_vendor_members(
            db,
            vendor.id,
            type=NotificationType.VERIFICATION,
            title="Business verification approved",
            body=f"Your business verification is approved and valid until {expires_at.astimezone(UTC).strftime('%d %b %Y')}.",
            link="/vendor/profile",
            entity_type="vendor",
            entity_id=vendor.id,
        )
    else:
        status = VerificationStatus.REJECTED if data.outcome == "rejected" else VerificationStatus.EXPIRED
        record.status = status
        record.expires_at = data.expires_at
        if vendor.verification_status != VerificationStatus.VERIFIED:
            vendor.verification_status = status
        notify_vendor_members(
            db,
            vendor.id,
            type=NotificationType.VERIFICATION,
            title=f"Business verification {data.outcome}",
            body=f"Your verification submission was marked {data.outcome}: {data.reason.strip()}",
            link="/vendor/profile",
            entity_type="vendor_verification",
            entity_id=record.id,
        )
    log_audit(
        db,
        action=f"verification.{data.outcome}",
        entity_type="vendor_verification",
        entity_id=record.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        vendor_id=vendor.id,
        meta={"reason": data.reason.strip(), "expires_at": iso(record.expires_at)},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(record)
    return record


# --------------------------------------------------------------------------- users
def list_users(
    db: Session, *, q: str | None, account_type: str | None, is_active: bool | None, page: int, page_size: int
) -> tuple[list[dict[str, Any]], int, int, int]:
    stmt = select(User).order_by(User.created_at.desc())
    if q:
        pattern = f"%{q.strip().lower()}%"
        stmt = stmt.where(func.lower(User.email).like(pattern) | func.lower(User.full_name).like(pattern))
    if account_type:
        try:
            stmt = stmt.where(User.account_type == AccountType(account_type))
        except ValueError as exc:
            raise ValidationError("Invalid account type filter") from exc
    if is_active is not None:
        stmt = stmt.where(User.is_active.is_(is_active))
    rows, total, page, page_size = paginated(db, stmt, page=page, page_size=page_size)
    items = []
    for user in rows:
        org = db.execute(
            select(Organisation.id, Organisation.name)
            .join(
                __import__("app.models.core", fromlist=["OrganisationMember"]).OrganisationMember,
                __import__("app.models.core", fromlist=["OrganisationMember"]).OrganisationMember.organisation_id
                == Organisation.id,
            )
            .where(__import__("app.models.core", fromlist=["OrganisationMember"]).OrganisationMember.user_id == user.id)
        ).first()
        vendor = db.execute(select(Vendor.id, Vendor.display_name).where(Vendor.owner_user_id == user.id)).first()
        items.append(
            {
                "id": str(user.id),
                "email": user.email,
                "full_name": user.full_name,
                "phone": user.phone,
                "account_type": user.account_type.value,
                "admin_scope": user.admin_scope.value if user.admin_scope else None,
                "is_active": user.is_active,
                "last_login_at": iso(user.last_login_at),
                "created_at": iso(user.created_at),
                "organisation": {"id": str(org[0]), "name": org[1]} if org else None,
                "vendor": {"id": str(vendor[0]), "display_name": vendor[1]} if vendor else None,
            }
        )
    return items, total, page, page_size


def set_user_status(db: Session, auth: AuthContext, user_id: uuid.UUID, *, is_active: bool) -> User:
    require_admin(auth, "admin.users")
    user = db.get(User, user_id)
    if not user:
        raise NotFoundError("User not found")
    if user.id == auth.user.id:
        raise ForbiddenError("You cannot change the status of your own account", code="CANNOT_MODIFY_SELF")
    if user.account_type == AccountType.ADMIN:
        raise ForbiddenError(
            "Administrator accounts cannot be deactivated from this console", code="CANNOT_MODIFY_ADMIN"
        )
    if user.is_active == is_active:
        return user
    user.is_active = is_active
    if not is_active:
        user.token_version += 1
        db.execute(
            update(RefreshToken)
            .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=utcnow())
        )
    log_audit(
        db,
        action="admin.user_status_changed",
        entity_type="user",
        entity_id=user.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        meta={"is_active": is_active, "target_email": user.email},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(user)
    return user


# --------------------------------------------------------------------------- audit
def list_audit_events(
    db: Session,
    *,
    action: str | None,
    actor_user_id: uuid.UUID | None,
    entity_type: str | None,
    organisation_id: uuid.UUID | None,
    date_from: str | None,
    date_to: str | None,
    page: int,
    page_size: int,
) -> tuple[list[dict[str, Any]], int, int, int]:
    stmt = select(AuditLog).order_by(AuditLog.seq.desc())
    if action:
        stmt = stmt.where(AuditLog.action == action)
    if actor_user_id:
        stmt = stmt.where(AuditLog.actor_user_id == actor_user_id)
    if entity_type:
        stmt = stmt.where(AuditLog.entity_type == entity_type)
    if organisation_id:
        stmt = stmt.where(AuditLog.organisation_id == organisation_id)
    for raw, is_from in ((date_from, True), (date_to, False)):
        if not raw:
            continue
        try:
            parsed = (
                datetime.fromisoformat(raw).replace(tzinfo=UTC)
                if len(raw) == 10
                else datetime.fromisoformat(raw).astimezone(UTC)
            )
        except ValueError as exc:
            raise ValidationError("Invalid date filter; use YYYY-MM-DD") from exc
        if len(raw) == 10:
            stmt = stmt.where(
                AuditLog.occurred_at >= parsed if is_from else AuditLog.occurred_at < parsed + timedelta(days=1)
            )
        else:
            stmt = stmt.where(AuditLog.occurred_at >= parsed if is_from else AuditLog.occurred_at <= parsed)
    rows, total, page, page_size = paginated(db, stmt, page=page, page_size=page_size)
    actor_ids = {row.actor_user_id for row in rows if row.actor_user_id}
    actors = (
        {
            u.id: {"email": u.email, "full_name": u.full_name}
            for u in db.execute(select(User).where(User.id.in_(actor_ids))).scalars()
        }
        if actor_ids
        else {}
    )
    items = [
        {
            "id": row.id,
            "seq": row.seq,
            "occurred_at": iso(row.occurred_at),
            "actor_user_id": str(row.actor_user_id) if row.actor_user_id else None,
            "actor": actors.get(row.actor_user_id),
            "actor_role": row.actor_role,
            "organisation_id": str(row.organisation_id) if row.organisation_id else None,
            "vendor_id": str(row.vendor_id) if row.vendor_id else None,
            "action": row.action,
            "entity_type": row.entity_type,
            "entity_id": row.entity_id,
            "ip_address": row.ip_address,
            "metadata": row.meta or {},
            "prev_hash": row.prev_hash,
            "event_hash": row.event_hash,
        }
        for row in rows
    ]
    return items, total, page, page_size


def audit_integrity(db: Session) -> dict[str, Any]:
    return verify_audit_chain(db)


# --------------------------------------------------------------------------- finance
def finance_overview(db: Session, *, page: int, page_size: int) -> dict[str, Any]:
    stmt = (
        select(Invoice, Organisation.name, Vendor.display_name, PurchaseOrder.po_number)
        .join(Organisation, Organisation.id == Invoice.organisation_id)
        .join(Vendor, Vendor.id == Invoice.vendor_id)
        .join(PurchaseOrder, PurchaseOrder.id == Invoice.purchase_order_id)
        .order_by(Invoice.issued_at.desc())
    )
    total = int(db.execute(select(func.count()).select_from(stmt.order_by(None).subquery())).scalar_one())
    page = max(int(page), 1)
    page_size = min(max(int(page_size), 1), 100)
    rows = db.execute(stmt.offset((page - 1) * page_size).limit(page_size)).all()
    from app.services.serializers import invoice_dict

    items = []
    for invoice, org_name, vendor_name, po_number in rows:
        payload = invoice_dict(db, invoice)
        payload["organisation_name"] = org_name
        payload["vendor_name"] = vendor_name
        payload["po_number"] = po_number
        items.append(payload)
    totals = {
        "invoiced_value": round(_sum(db, Invoice.total_amount, Invoice.status != InvoiceStatus.CANCELLED), 2),
        "confirmed_payments": round(_sum(db, Payment.amount, Payment.status == PaymentStatus.CONFIRMED), 2),
        "pending_payments": round(_sum(db, Payment.amount, Payment.status == PaymentStatus.RECORDED), 2),
        "invoices_total": _count(db, Invoice, Invoice.status != InvoiceStatus.CANCELLED),
        "invoices_paid": _count(db, Invoice, Invoice.status == InvoiceStatus.PAID),
        "invoices_partially_paid": _count(db, Invoice, Invoice.status == InvoiceStatus.PARTIALLY_PAID),
        "invoices_issued": _count(db, Invoice, Invoice.status == InvoiceStatus.ISSUED),
    }
    return {
        "totals": totals,
        "invoices": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "note": "Payment records are manually recorded and confirmed by the parties; ONVORA does not process funds.",
    }


# --------------------------------------------------------------------------- matching weights
def _weight_row(row: MatchingWeightConfig | None) -> dict[str, Any]:
    if row is None:
        return {"weights": dict(DEFAULT_WEIGHTS), "version": 0, "updated_at": None, "updated_by": None}
    return {
        "weights": {key: float(row.weights.get(key, DEFAULT_WEIGHTS[key])) for key in DEFAULT_WEIGHTS},
        "version": row.version,
        "updated_at": iso(row.updated_at),
        "updated_by": str(row.updated_by) if row.updated_by else None,
    }


def get_matching_weights(db: Session) -> dict[str, Any]:
    default_row = db.execute(
        select(MatchingWeightConfig).where(MatchingWeightConfig.scope_key == "default")
    ).scalar_one_or_none()
    overrides = list(
        db.execute(
            select(MatchingWeightConfig)
            .where(MatchingWeightConfig.scope_key != "default")
            .order_by(MatchingWeightConfig.scope_key.asc())
        ).scalars()
    )
    categories = {str(c.id): c.name for c in db.execute(select(Category)).scalars()}
    return {
        "default": _weight_row(default_row),
        "category_overrides": [
            {
                "category_id": str(row.category_id) if row.category_id else None,
                "category_name": categories.get(str(row.category_id)) if row.category_id else None,
                **_weight_row(row),
            }
            for row in overrides
        ],
        "factors": [
            {"key": "category", "label": "Category match", "description": "Vendor offers the requested category."},
            {
                "key": "specification",
                "label": "Specification match",
                "description": "Share of request specifications evidenced in the vendor's catalogue.",
            },
            {
                "key": "location",
                "label": "Location / serviceability",
                "description": "Vendor service locations cover the delivery city or state.",
            },
            {
                "key": "price",
                "label": "Price competitiveness",
                "description": "Quotation or indicative catalogue price vs the buyer's stated budget reference.",
            },
            {
                "key": "delivery",
                "label": "Delivery fit",
                "description": "Quoted delivery days vs the buyer's required timeline.",
            },
            {
                "key": "reliability",
                "label": "Vendor reliability",
                "description": "Verification status, completed orders and verified buyer reviews on record.",
            },
        ],
        "score_version": "matching-v1.0",
    }


def set_matching_weights(db: Session, auth: AuthContext, data: MatchingWeightsIn) -> dict[str, Any]:
    require_admin(auth, "admin.matching")
    category_id = data.category_id
    if category_id is not None:
        if not db.get(Category, category_id):
            raise ValidationError("Category not found", code="INVALID_CATEGORY")
        scope_key = f"category:{category_id}"
    else:
        scope_key = "default"
    row = db.execute(
        select(MatchingWeightConfig).where(MatchingWeightConfig.scope_key == scope_key)
    ).scalar_one_or_none()
    weights = {key: round(float(value), 2) for key, value in data.weights.items()}
    if row is None:
        row = MatchingWeightConfig(
            scope_key=scope_key, category_id=category_id, version=1, weights=weights, updated_by=auth.user.id
        )
        db.add(row)
    else:
        row.weights = weights
        row.version += 1
        row.updated_by = auth.user.id
    db.flush()
    log_audit(
        db,
        action="matching_weights.updated",
        entity_type="matching_weight_config",
        entity_id=row.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        meta={"scope_key": scope_key, "weights": weights, "version": row.version},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(row)
    return {"scope_key": scope_key, "category_id": str(category_id) if category_id else None, **_weight_row(row)}


# --------------------------------------------------------------------------- disputes
def list_admin_disputes(
    db: Session, *, status_filter: str | None, page: int, page_size: int
) -> tuple[list[Dispute], int, int, int]:
    stmt = select(Dispute).order_by(Dispute.created_at.desc())
    if status_filter:
        try:
            stmt = stmt.where(Dispute.status == DisputeStatus(status_filter))
        except ValueError as exc:
            raise ValidationError("Invalid dispute status filter") from exc
    else:
        stmt = stmt.where(Dispute.status != DisputeStatus.WITHDRAWN)
    rows, total, page, page_size = paginated(db, stmt, page=page, page_size=page_size)
    return list(rows), total, page, page_size


def resolve_dispute(db: Session, auth: AuthContext, dispute_id: uuid.UUID, data) -> Dispute:
    require_admin(auth, "admin.disputes")
    dispute = db.get(Dispute, dispute_id)
    if not dispute:
        raise NotFoundError("Dispute not found")
    if dispute.status not in {DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW}:
        raise ConflictError("This dispute has already been closed", code="DISPUTE_ALREADY_CLOSED")
    now = utcnow()
    dispute.status = DisputeStatus.RESOLVED if data.outcome == "resolved" else DisputeStatus.REJECTED
    dispute.resolution = data.resolution.strip()
    dispute.resolved_by = auth.user.id
    dispute.resolved_at = now
    po_link_buyer = f"/orders/{dispute.purchase_order_id}" if dispute.purchase_order_id else "/disputes"
    po_link_vendor = f"/vendor/orders/{dispute.purchase_order_id}" if dispute.purchase_order_id else "/vendor/orders"
    verb = "resolved" if data.outcome == "resolved" else "rejected"
    notify_org_admins(
        db,
        dispute.organisation_id,
        type=NotificationType.DISPUTE,
        title=f"Dispute {dispute.reference} {verb}",
        body=f"ONVORA administration marked dispute {dispute.reference} as {verb}: {data.resolution.strip()[:300]}",
        link=po_link_buyer,
        entity_type="dispute",
        entity_id=dispute.id,
    )
    notify_vendor_members(
        db,
        dispute.vendor_id,
        type=NotificationType.DISPUTE,
        title=f"Dispute {dispute.reference} {verb}",
        body=f"ONVORA administration marked dispute {dispute.reference} as {verb}: {data.resolution.strip()[:300]}",
        link=po_link_vendor,
        entity_type="dispute",
        entity_id=dispute.id,
    )
    log_audit(
        db,
        action=f"dispute.{verb}",
        entity_type="dispute",
        entity_id=dispute.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=dispute.organisation_id,
        vendor_id=dispute.vendor_id,
        meta={"reference": dispute.reference, "outcome": data.outcome, "resolution": data.resolution.strip()},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(dispute)
    return dispute
