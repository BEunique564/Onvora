"""Post-award lifecycle: orders, contracts, milestones, invoices, payments, reviews and disputes."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import CurrentAuth, DbSession
from app.core.errors import NotFoundError, ValidationError
from app.models.award import (
    Contract,
    DeliveryMilestone,
    Dispute,
    Invoice,
    PurchaseOrder,
)
from app.models.core import Organisation
from app.models.enums import (
    AccountType,
    ContractStatus,
    DisputeStatus,
    InvoiceStatus,
    OrgMemberRole,
    PurchaseOrderStatus,
)
from app.models.request import ProcurementRequest
from app.models.vendor import Vendor
from app.schemas.procurement import (
    DisputeCreateIn,
    InvoiceCreateIn,
    MilestoneCreateIn,
    MilestoneUpdateIn,
    PaymentRecordIn,
    ReviewCreateIn,
)
from app.services import awards as award_service
from app.services.access import require_org, require_vendor
from app.services.serializers import (
    contract_dict,
    dispute_dict,
    invoice_dict,
    iso,
    milestone_dict,
    order_detail_dict,
    payment_dict,
    po_dict,
    review_dict,
)

router = APIRouter(tags=["orders"])


# --------------------------------------------------------------------------- list & detail
def _order_scope(db: Session, auth: CurrentAuth):
    if auth.user.account_type == AccountType.BUYER:
        org, member = require_org(db, auth, "order.view")
        return PurchaseOrder.organisation_id == org.id, "buyer", member
    if auth.user.account_type == AccountType.VENDOR:
        vendor, member = require_vendor(db, auth, "order.view")
        return PurchaseOrder.vendor_id == vendor.id, "vendor", member
    raise NotFoundError("Orders not found")


def _order_list_item(db: Session, po: PurchaseOrder) -> dict[str, Any]:
    payload = po_dict(db, po)
    total = int(
        db.execute(
            select(func.count(DeliveryMilestone.id)).where(DeliveryMilestone.purchase_order_id == po.id)
        ).scalar_one()
    )
    confirmed = int(
        db.execute(
            select(func.count(DeliveryMilestone.id)).where(
                DeliveryMilestone.purchase_order_id == po.id,
                DeliveryMilestone.confirmed_by_buyer_at.is_not(None),
            )
        ).scalar_one()
    )
    next_due = db.execute(
        select(func.min(DeliveryMilestone.due_date)).where(
            DeliveryMilestone.purchase_order_id == po.id,
            DeliveryMilestone.confirmed_by_buyer_at.is_(None),
        )
    ).scalar_one()
    invoice_count = int(
        db.execute(
            select(func.count(Invoice.id)).where(
                Invoice.purchase_order_id == po.id, Invoice.status != InvoiceStatus.CANCELLED
            )
        ).scalar_one()
    )
    payload.update(
        {
            "milestones_total": total,
            "milestones_confirmed": confirmed,
            "next_due_date": iso(next_due),
            "invoice_count": invoice_count,
        }
    )
    return payload


@router.get("/orders")
def list_orders(
    auth: CurrentAuth,
    db: DbSession,
    status: str | None = Query(default=None),
    q: str | None = Query(default=None, max_length=120),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
) -> dict[str, Any]:
    scope, side, _member = _order_scope(db, auth)
    valid_statuses = {s.value for s in PurchaseOrderStatus}
    base = select(PurchaseOrder).where(scope)
    if status:
        if status not in valid_statuses:
            raise ValidationError("Invalid order status filter")
        base = base.where(PurchaseOrder.status == PurchaseOrderStatus(status))
    counts_rows = db.execute(
        select(PurchaseOrder.status, func.count(PurchaseOrder.id)).where(scope).group_by(PurchaseOrder.status)
    ).all()
    counts = {s.value: 0 for s in PurchaseOrderStatus}
    for st, cnt in counts_rows:
        counts[st.value] = int(cnt)
    stmt = base.order_by(PurchaseOrder.created_at.desc())
    if q:
        pattern = f"%{q.strip()}%"
        stmt = stmt.join(ProcurementRequest, ProcurementRequest.id == PurchaseOrder.request_id).where(
            or_(
                PurchaseOrder.po_number.ilike(pattern),
                ProcurementRequest.title.ilike(pattern),
                ProcurementRequest.reference_code.ilike(pattern),
            )
        )
    total = int(db.execute(select(func.count()).select_from(stmt.order_by(None).subquery())).scalar_one())
    rows = list(db.execute(stmt.offset((page - 1) * page_size).limit(page_size)).scalars())
    return {
        "items": [_order_list_item(db, po) for po in rows],
        "total": total,
        "page": page,
        "page_size": page_size,
        "counts": counts,
        "my_party": side,
    }


def _order_payload(db: Session, auth: CurrentAuth, po: PurchaseOrder) -> dict[str, Any]:
    po, side, member = award_service.get_order_for_party(db, auth, po.id)
    payload = order_detail_dict(db, po)
    contract = db.execute(select(Contract).where(Contract.purchase_order_id == po.id)).scalar_one_or_none()
    dispute = (
        db.execute(select(Dispute).where(Dispute.purchase_order_id == po.id).order_by(Dispute.created_at.desc()))
        .scalars()
        .first()
    )
    if side == "buyer":
        is_admin = member.role == OrgMemberRole.ORG_ADMIN
        signed = bool(contract and contract.buyer_signed_at)
    else:
        is_admin = getattr(member, "role", None) == "vendor_admin"
        signed = bool(contract and contract.vendor_signed_at)
    closed = po.status in {PurchaseOrderStatus.COMPLETED, PurchaseOrderStatus.CANCELLED}
    invoices = payload["invoices"]
    payable_invoice = any(inv["status"] in {"issued", "partially_paid"} for inv in invoices)
    recorded_payments = any(p["status"] == "recorded" for inv in invoices for p in inv["payments"])
    has_invoice = len(invoices) > 0
    payload["my_party"] = side
    payload["my_role"] = member.role.value if side == "buyer" else getattr(member, "role", "vendor_admin")
    payload["capabilities"] = {
        "can_acknowledge": side == "vendor" and is_admin and po.status == PurchaseOrderStatus.ISSUED,
        "can_sign_contract": bool(
            is_admin
            and contract is not None
            and not signed
            and contract.status in {ContractStatus.PENDING_SIGNATURE, ContractStatus.SIGNED_BUYER}
        ),
        "can_add_milestone": bool(is_admin and not closed),
        "can_update_milestone": bool(side == "vendor" and is_admin and not closed),
        "can_confirm_milestone": bool(side == "buyer" and is_admin and not closed),
        "can_create_invoice": bool(
            side == "vendor"
            and is_admin
            and po.status in {PurchaseOrderStatus.ACKNOWLEDGED, PurchaseOrderStatus.COMPLETED}
            and not has_invoice
        ),
        "can_record_payment": bool(side == "buyer" and is_admin and payable_invoice),
        "can_confirm_payment": bool(side == "vendor" and is_admin and recorded_payments),
        "can_review": bool(
            side == "buyer" and is_admin and po.status == PurchaseOrderStatus.COMPLETED and payload["review"] is None
        ),
        "can_dispute": bool(
            po.status != PurchaseOrderStatus.CANCELLED
            and not (dispute and dispute.status in {DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW})
        ),
        "can_withdraw_dispute": bool(
            dispute
            and dispute.status in {DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW}
            and dispute.raised_by_party == side
        ),
    }
    return payload


@router.get("/orders/{po_id}")
def get_order(po_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    po, _side, _member = award_service.get_order_for_party(db, auth, po_id)
    return _order_payload(db, auth, po)


@router.post("/orders/{po_id}/acknowledge")
def acknowledge_order(po_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    po = award_service.acknowledge_order(db, auth, po_id)
    return _order_payload(db, auth, po)


@router.post("/orders/{po_id}/milestones", status_code=201)
def create_milestone(po_id: uuid.UUID, data: MilestoneCreateIn, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    milestone = award_service.add_milestone(
        db, auth, po_id, title=data.title, description=data.description, due_date=data.due_date
    )
    return milestone_dict(milestone)


@router.post("/milestones/{milestone_id}/update")
def update_milestone(
    milestone_id: uuid.UUID, data: MilestoneUpdateIn, auth: CurrentAuth, db: DbSession
) -> dict[str, Any]:
    milestone = award_service.update_milestone(db, auth, milestone_id, data)
    return milestone_dict(milestone)


@router.post("/milestones/{milestone_id}/confirm")
def confirm_milestone(milestone_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    milestone = award_service.confirm_milestone(db, auth, milestone_id)
    po = db.get(PurchaseOrder, milestone.purchase_order_id)
    return {
        "milestone": milestone_dict(milestone),
        "purchase_order_status": po.status.value if po else None,
        "order_completed": bool(po and po.status == PurchaseOrderStatus.COMPLETED),
    }


@router.post("/contracts/{contract_id}/sign")
def sign_contract(contract_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    contract = award_service.sign_contract(db, auth, contract_id)
    payload = contract_dict(db, contract)
    po = db.get(PurchaseOrder, contract.purchase_order_id)
    if po:
        payload["purchase_order_status"] = po.status.value
    return payload


# --------------------------------------------------------------------------- invoices & payments
@router.get("/invoices")
def list_invoices(
    auth: CurrentAuth,
    db: DbSession,
    status: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
) -> dict[str, Any]:
    if auth.user.account_type == AccountType.BUYER:
        org, _member = require_org(db, auth, "order.view")
        scope = Invoice.organisation_id == org.id
        side = "buyer"
    elif auth.user.account_type == AccountType.VENDOR:
        vendor, _member = require_vendor(db, auth, "order.view")
        scope = Invoice.vendor_id == vendor.id
        side = "vendor"
    else:
        raise NotFoundError("Invoices not found")
    stmt = select(Invoice).where(scope)
    if status:
        valid = {s.value for s in InvoiceStatus}
        if status not in valid:
            raise ValidationError("Invalid invoice status filter")
        stmt = stmt.where(Invoice.status == InvoiceStatus(status))
    total = int(db.execute(select(func.count()).select_from(stmt.subquery())).scalar_one())
    rows = list(
        db.execute(stmt.order_by(Invoice.issued_at.desc()).offset((page - 1) * page_size).limit(page_size)).scalars()
    )
    items = []
    for invoice in rows:
        payload = invoice_dict(db, invoice)
        po = db.get(PurchaseOrder, invoice.purchase_order_id)
        vendor = db.get(Vendor, invoice.vendor_id)
        org = db.get(Organisation, invoice.organisation_id)
        payload["po_number"] = po.po_number if po else None
        payload["po_id"] = str(po.id) if po else None
        payload["vendor_name"] = vendor.display_name if vendor else None
        payload["organisation_name"] = org.name if org else None
        items.append(payload)
    return {"items": items, "total": total, "page": page, "page_size": page_size, "my_party": side}


@router.post("/orders/{po_id}/invoices", status_code=201)
def create_invoice(po_id: uuid.UUID, data: InvoiceCreateIn, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    invoice = award_service.create_invoice(db, auth, po_id, data)
    return invoice_dict(db, invoice)


@router.post("/invoices/{invoice_id}/payments", status_code=201)
def record_payment(invoice_id: uuid.UUID, data: PaymentRecordIn, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    payment = award_service.record_payment(db, auth, invoice_id, data)
    invoice = db.get(Invoice, payment.invoice_id)
    return {"payment": payment_dict(payment), "invoice": invoice_dict(db, invoice)}


@router.post("/payments/{payment_id}/confirm")
def confirm_payment(payment_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    payment = award_service.confirm_payment(db, auth, payment_id)
    invoice = db.get(Invoice, payment.invoice_id)
    return {"payment": payment_dict(payment), "invoice": invoice_dict(db, invoice)}


# --------------------------------------------------------------------------- reviews
@router.post("/orders/{po_id}/review", status_code=201)
def create_review(po_id: uuid.UUID, data: ReviewCreateIn, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    review = award_service.create_review(db, auth, po_id, data)
    return review_dict(review)


# --------------------------------------------------------------------------- disputes
@router.get("/disputes")
def list_disputes(
    auth: CurrentAuth,
    db: DbSession,
    status: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
) -> dict[str, Any]:
    if auth.user.account_type == AccountType.BUYER:
        org, _member = require_org(db, auth)
        scope = Dispute.organisation_id == org.id
    elif auth.user.account_type == AccountType.VENDOR:
        vendor, _member = require_vendor(db, auth)
        scope = Dispute.vendor_id == vendor.id
    else:
        raise NotFoundError("Disputes not found")
    stmt = select(Dispute).where(scope)
    if status:
        valid = {s.value for s in DisputeStatus}
        if status not in valid:
            raise ValidationError("Invalid dispute status filter")
        stmt = stmt.where(Dispute.status == DisputeStatus(status))
    total = int(db.execute(select(func.count()).select_from(stmt.subquery())).scalar_one())
    rows = list(
        db.execute(stmt.order_by(Dispute.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).scalars()
    )
    return {"items": [dispute_dict(db, d) for d in rows], "total": total, "page": page, "page_size": page_size}


@router.post("/disputes", status_code=201)
def create_dispute(data: DisputeCreateIn, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    dispute = award_service.create_dispute(db, auth, data)
    return dispute_dict(db, dispute)


@router.get("/disputes/{dispute_id}")
def get_dispute(dispute_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    dispute = award_service.get_dispute_for_party(db, auth, dispute_id)
    return dispute_dict(db, dispute)


@router.post("/disputes/{dispute_id}/withdraw")
def withdraw_dispute(dispute_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    dispute = award_service.withdraw_dispute(db, auth, dispute_id)
    return dispute_dict(db, dispute)
