"""Role-specific dashboard and analytics aggregations computed from live records."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.clock import utcnow
from app.models.award import (
    Contract,
    DeliveryMilestone,
    Dispute,
    Invoice,
    Payment,
    PurchaseOrder,
    Review,
)
from app.models.comms import Notification
from app.models.core import Category, Organisation
from app.models.enums import (
    ContractStatus,
    DisputeStatus,
    InvitationStatusForVendor,
    InvoiceStatus,
    MilestoneStatus,
    PaymentStatus,
    PurchaseOrderStatus,
    QuotationStatus,
    RequestStatus,
)
from app.models.quotation import Quotation
from app.models.request import ProcurementRequest
from app.models.vendor import (
    CatalogueItem,
    Vendor,
    VendorCategory,
    VendorServiceLocation,
)
from app.services import requests as request_service
from app.services.access import require_org, require_vendor
from app.services.matching import evaluate_request_for_vendor
from app.services.serializers import (
    iso,
    money,
    request_summary_dict,
)

ACTIVE_QUOTE_STATUSES = (
    QuotationStatus.SUBMITTED,
    QuotationStatus.CLARIFICATION_REQUESTED,
    QuotationStatus.REVISED,
)
OPEN_INVOICE_STATUSES = (InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID)
IN_FLIGHT_PO_STATUSES = (PurchaseOrderStatus.ISSUED, PurchaseOrderStatus.ACKNOWLEDGED)


def _dec(value: Any) -> Decimal:
    return Decimal(str(value or 0))


def _month_label(dt: datetime) -> str:
    return dt.astimezone(UTC).strftime("%Y-%m")


def _last_months(count: int = 6) -> list[str]:
    now = utcnow()
    months: list[str] = []
    year, month = now.year, now.month
    for _ in range(count):
        months.append(f"{year:04d}-{month:02d}")
        month -= 1
        if month == 0:
            month = 12
            year -= 1
    months.reverse()
    return months


def _month_series(rows: list[tuple[datetime, Decimal]]) -> list[dict[str, Any]]:
    months = _last_months(6)
    totals: dict[str, Decimal] = {m: Decimal("0") for m in months}
    counts: dict[str, int] = dict.fromkeys(months, 0)
    for created_at, amount in rows:
        if created_at is None:
            continue
        key = _month_label(created_at)
        if key in totals:
            totals[key] += _dec(amount)
            counts[key] += 1
    return [{"month": m, "value": money(totals[m]), "count": counts[m]} for m in months]


def _unread(db: Session, user_id: uuid.UUID) -> int:
    return int(
        db.execute(
            select(func.count(Notification.id)).where(Notification.user_id == user_id, Notification.read_at.is_(None))
        ).scalar_one()
    )


def _order_card(db: Session, po: PurchaseOrder, *, side: str) -> dict[str, Any]:
    vendor = db.get(Vendor, po.vendor_id)
    org = db.get(Organisation, po.organisation_id)
    req = db.get(ProcurementRequest, po.request_id)
    next_due = db.execute(
        select(func.min(DeliveryMilestone.due_date)).where(
            DeliveryMilestone.purchase_order_id == po.id, DeliveryMilestone.confirmed_by_buyer_at.is_(None)
        )
    ).scalar_one()
    base = f"/vendor/orders/{po.id}" if side == "vendor" else f"/orders/{po.id}"
    return {
        "id": str(po.id),
        "po_number": po.po_number,
        "request_id": str(po.request_id),
        "request_title": req.title if req else None,
        "organisation_name": org.name if org else None,
        "vendor_name": vendor.display_name if vendor else None,
        "total_amount": money(po.total_amount),
        "currency": po.currency,
        "status": po.status.value,
        "next_due_date": iso(next_due),
        "created_at": iso(po.created_at),
        "link": base,
    }


# --------------------------------------------------------------------------- buyer dashboard
def buyer_dashboard(db: Session, auth) -> dict[str, Any]:
    org, member = require_org(db, auth)
    request_service.expire_overdue_requests(db)

    req_counts = {s.value: 0 for s in RequestStatus}
    for st, cnt in db.execute(
        select(ProcurementRequest.status, func.count(ProcurementRequest.id))
        .where(ProcurementRequest.organisation_id == org.id)
        .group_by(ProcurementRequest.status)
    ).all():
        req_counts[st.value] = int(cnt)

    active_requests = list(
        db.execute(
            select(ProcurementRequest)
            .where(
                ProcurementRequest.organisation_id == org.id,
                ProcurementRequest.status.in_([RequestStatus.OPEN, RequestStatus.UNDER_REVIEW]),
            )
            .order_by(ProcurementRequest.created_at.desc())
            .limit(6)
        ).scalars()
    )

    quote_rows = db.execute(
        select(Quotation, ProcurementRequest, Vendor)
        .join(ProcurementRequest, ProcurementRequest.id == Quotation.request_id)
        .join(Vendor, Vendor.id == Quotation.vendor_id)
        .where(ProcurementRequest.organisation_id == org.id, Quotation.status != QuotationStatus.WITHDRAWN)
        .order_by(Quotation.submitted_at.desc())
    ).all()
    active_quotes = [row for row in quote_rows if row[0].status in ACTIVE_QUOTE_STATUSES]
    recent_quotes = [
        {
            "id": str(q.id),
            "request_id": str(req.id),
            "request_title": req.title,
            "request_reference": req.reference_code,
            "vendor_id": str(vendor.id),
            "vendor_name": vendor.display_name,
            "vendor_verified": vendor.verification_status.value == "verified",
            "status": q.status.value,
            "version_number": q.version_number,
            "currency": q.currency,
            "total_amount": money(q.total_amount),
            "delivery_days": q.delivery_days,
            "submitted_at": iso(q.submitted_at),
            "revised_at": iso(q.revised_at),
            "link": f"/requirements/{req.id}",
        }
        for q, req, vendor in quote_rows[:5]
    ]

    po_counts = {s.value: 0 for s in PurchaseOrderStatus}
    for st, cnt in db.execute(
        select(PurchaseOrder.status, func.count(PurchaseOrder.id))
        .where(PurchaseOrder.organisation_id == org.id)
        .group_by(PurchaseOrder.status)
    ).all():
        po_counts[st.value] = int(cnt)

    in_flight = list(
        db.execute(
            select(PurchaseOrder)
            .where(PurchaseOrder.organisation_id == org.id, PurchaseOrder.status.in_(IN_FLIGHT_PO_STATUSES))
            .order_by(PurchaseOrder.created_at.desc())
            .limit(4)
        ).scalars()
    )
    awarded_total = db.execute(
        select(func.coalesce(func.sum(PurchaseOrder.total_amount), 0)).where(
            PurchaseOrder.organisation_id == org.id, PurchaseOrder.status != PurchaseOrderStatus.CANCELLED
        )
    ).scalar_one()
    invoiced_total = db.execute(
        select(func.coalesce(func.sum(Invoice.total_amount), 0)).where(
            Invoice.organisation_id == org.id, Invoice.status != InvoiceStatus.CANCELLED
        )
    ).scalar_one()
    paid_total = db.execute(
        select(func.coalesce(func.sum(Payment.amount), 0)).where(
            Payment.organisation_id == org.id, Payment.status.in_([PaymentStatus.RECORDED, PaymentStatus.CONFIRMED])
        )
    ).scalar_one()

    contracts_to_sign = int(
        db.execute(
            select(func.count(Contract.id))
            .join(PurchaseOrder, PurchaseOrder.id == Contract.purchase_order_id)
            .where(
                Contract.organisation_id == org.id,
                Contract.buyer_signed_at.is_(None),
                Contract.status.in_([ContractStatus.PENDING_SIGNATURE, ContractStatus.SIGNED_BUYER]),
                PurchaseOrder.status != PurchaseOrderStatus.CANCELLED,
            )
        ).scalar_one()
    )
    milestones_to_confirm = int(
        db.execute(
            select(func.count(DeliveryMilestone.id))
            .join(PurchaseOrder, PurchaseOrder.id == DeliveryMilestone.purchase_order_id)
            .where(
                PurchaseOrder.organisation_id == org.id,
                DeliveryMilestone.status == MilestoneStatus.COMPLETED,
                DeliveryMilestone.confirmed_by_buyer_at.is_(None),
                PurchaseOrder.status.in_(IN_FLIGHT_PO_STATUSES),
            )
        ).scalar_one()
    )
    invoices_to_pay = int(
        db.execute(
            select(func.count(Invoice.id)).where(
                Invoice.organisation_id == org.id, Invoice.status.in_(OPEN_INVOICE_STATUSES)
            )
        ).scalar_one()
    )
    open_disputes = int(
        db.execute(
            select(func.count(Dispute.id)).where(
                Dispute.organisation_id == org.id, Dispute.status.in_([DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW])
            )
        ).scalar_one()
    )

    return {
        "organisation": {
            "id": str(org.id),
            "name": org.name,
            "role": member.role.value,
            "onboarding_completed": org.onboarding_completed,
        },
        "generated_at": iso(utcnow()),
        "counts": {
            "requests": req_counts,
            "requests_total": sum(req_counts.values()),
            "active_quotes": len(active_quotes),
            "orders": po_counts,
            "orders_total": sum(po_counts.values()),
            "unread_notifications": _unread(db, auth.user.id),
        },
        "totals": {
            "awarded_value": money(awarded_total),
            "invoiced_value": money(invoiced_total),
            "paid_value": money(paid_total),
            "currency": "INR",
        },
        "action_items": {
            "contracts_to_sign": contracts_to_sign,
            "milestones_to_confirm": milestones_to_confirm,
            "invoices_to_pay": invoices_to_pay,
            "open_disputes": open_disputes,
        },
        "active_requests": [
            {**request_summary_dict(db, req), "link": f"/requirements/{req.id}"} for req in active_requests
        ],
        "recent_quotes": recent_quotes,
        "orders_in_flight": [_order_card(db, po, side="buyer") for po in in_flight],
    }


# --------------------------------------------------------------------------- vendor profile strength
def _vendor_completeness(db: Session, vendor: Vendor) -> dict[str, Any]:
    category_count = int(
        db.execute(
            select(func.count(VendorCategory.category_id)).where(VendorCategory.vendor_id == vendor.id)
        ).scalar_one()
    )
    location_count = int(
        db.execute(
            select(func.count(VendorServiceLocation.id)).where(VendorServiceLocation.vendor_id == vendor.id)
        ).scalar_one()
    )
    catalogue_count = int(
        db.execute(select(func.count(CatalogueItem.id)).where(CatalogueItem.vendor_id == vendor.id)).scalar_one()
    )
    checks = [
        ("Business description", bool(vendor.description and len(vendor.description) >= 40), "/vendor/profile"),
        ("Categories selected", category_count > 0, "/vendor/profile"),
        ("Service locations", location_count > 0, "/vendor/profile"),
        ("Catalogue items added", catalogue_count > 0, "/vendor/catalogue"),
        (
            "Contact & address details",
            bool(vendor.contact_email and vendor.contact_phone and vendor.address_line1 and vendor.pincode),
            "/vendor/profile",
        ),
        ("Business capabilities", bool(vendor.delivery_capabilities and vendor.warranty_support), "/vendor/profile"),
        (
            "GST / business verification submitted",
            vendor.verification_status.value != "not_submitted",
            "/vendor/verification",
        ),
        ("Business verification approved", vendor.verification_status.value == "verified", "/vendor/verification"),
    ]
    completed = sum(1 for _, ok, _ in checks if ok)
    percent = round(completed / len(checks) * 100)
    return {
        "percent": percent,
        "completed": completed,
        "total": len(checks),
        "items": [{"label": label, "completed": ok, "link": link} for label, ok, link in checks],
    }


# --------------------------------------------------------------------------- vendor dashboard
def vendor_dashboard(db: Session, auth) -> dict[str, Any]:
    vendor, member = require_vendor(db, auth)
    request_service.expire_overdue_requests(db)

    visible = request_service.list_visible_opportunities(db, vendor.id, include_non_open=False)
    quotes = {q.request_id: q for q in db.execute(select(Quotation).where(Quotation.vendor_id == vendor.id)).scalars()}
    opportunity_cards: list[dict[str, Any]] = []
    pending_invites = 0
    for req, invitation in visible:
        quote = quotes.get(req.id)
        match = None
        if req.status == RequestStatus.OPEN:
            raw = evaluate_request_for_vendor(db, req, vendor.id)
            match = raw
        if invitation and invitation.status in {InvitationStatusForVendor.INVITED, InvitationStatusForVendor.VIEWED}:
            pending_invites += 1
        summary = request_summary_dict(db, req, quote_count=0)
        summary.pop("quote_count", None)
        now = utcnow()
        summary.update(
            {
                "match_score": match["score"] if match else None,
                "match_completeness": match["data_completeness"] if match else None,
                "invited": bool(invitation),
                "invitation_status": invitation.status.value if invitation else None,
                "my_quote": (
                    {
                        "id": str(quote.id),
                        "status": quote.status.value,
                        "total_amount": money(quote.total_amount),
                        "version_number": quote.version_number,
                    }
                    if quote
                    else None
                ),
                "deadline_passed": req.quotation_deadline <= now,
                "can_quote": (
                    req.status == RequestStatus.OPEN
                    and req.quotation_deadline > now
                    and (quote is None or quote.status == QuotationStatus.WITHDRAWN)
                ),
                "link": f"/vendor/opportunities/{req.id}",
            }
        )
        opportunity_cards.append(summary)

    def _sort_key(item: dict[str, Any]):
        if item["my_quote"] and item["my_quote"]["status"] in {s.value for s in ACTIVE_QUOTE_STATUSES}:
            bucket = 2
        elif item["invited"]:
            bucket = 0
        else:
            bucket = 1
        return (
            bucket,
            -(item["match_score"] if item["match_score"] is not None else -1),
            item["quotation_deadline"] or "",
        )

    opportunity_cards.sort(key=_sort_key)

    quote_counts = {s.value: 0 for s in QuotationStatus}
    for q in quotes.values():
        quote_counts[q.status.value] += 1

    po_counts = {s.value: 0 for s in PurchaseOrderStatus}
    for st, cnt in db.execute(
        select(PurchaseOrder.status, func.count(PurchaseOrder.id))
        .where(PurchaseOrder.vendor_id == vendor.id)
        .group_by(PurchaseOrder.status)
    ).all():
        po_counts[st.value] = int(cnt)

    in_flight = list(
        db.execute(
            select(PurchaseOrder)
            .where(PurchaseOrder.vendor_id == vendor.id, PurchaseOrder.status.in_(IN_FLIGHT_PO_STATUSES))
            .order_by(PurchaseOrder.created_at.desc())
            .limit(4)
        ).scalars()
    )
    awarded_total = db.execute(
        select(func.coalesce(func.sum(PurchaseOrder.total_amount), 0)).where(
            PurchaseOrder.vendor_id == vendor.id, PurchaseOrder.status != PurchaseOrderStatus.CANCELLED
        )
    ).scalar_one()
    confirmed_payments = db.execute(
        select(func.coalesce(func.sum(Payment.amount), 0))
        .join(Invoice, Invoice.id == Payment.invoice_id)
        .where(Invoice.vendor_id == vendor.id, Payment.status == PaymentStatus.CONFIRMED)
    ).scalar_one()
    pending_payments = db.execute(
        select(func.coalesce(func.sum(Payment.amount), 0))
        .join(Invoice, Invoice.id == Payment.invoice_id)
        .where(Invoice.vendor_id == vendor.id, Payment.status == PaymentStatus.RECORDED)
    ).scalar_one()

    orders_to_acknowledge = po_counts.get(PurchaseOrderStatus.ISSUED.value, 0)
    contracts_to_sign = int(
        db.execute(
            select(func.count(Contract.id))
            .join(PurchaseOrder, PurchaseOrder.id == Contract.purchase_order_id)
            .where(
                Contract.vendor_id == vendor.id,
                Contract.vendor_signed_at.is_(None),
                Contract.status.in_([ContractStatus.PENDING_SIGNATURE, ContractStatus.SIGNED_BUYER]),
                PurchaseOrder.status != PurchaseOrderStatus.CANCELLED,
            )
        ).scalar_one()
    )
    payments_to_confirm = int(
        db.execute(
            select(func.count(Payment.id))
            .join(Invoice, Invoice.id == Payment.invoice_id)
            .where(Invoice.vendor_id == vendor.id, Payment.status == PaymentStatus.RECORDED)
        ).scalar_one()
    )
    milestones_in_progress = int(
        db.execute(
            select(func.count(DeliveryMilestone.id))
            .join(PurchaseOrder, PurchaseOrder.id == DeliveryMilestone.purchase_order_id)
            .where(
                PurchaseOrder.vendor_id == vendor.id,
                PurchaseOrder.status.in_(IN_FLIGHT_PO_STATUSES),
                DeliveryMilestone.status.in_([MilestoneStatus.PENDING, MilestoneStatus.IN_PROGRESS]),
            )
        ).scalar_one()
    )
    active_invites_list = [card for card in opportunity_cards if card["invitation_status"] in {"invited", "viewed"}][:4]

    return {
        "vendor": {
            "id": str(vendor.id),
            "display_name": vendor.display_name,
            "city": vendor.city,
            "state": vendor.state,
            "verification_status": vendor.verification_status.value,
            "onboarding_completed": vendor.onboarding_completed,
            "role": member.role,
        },
        "generated_at": iso(utcnow()),
        "profile_strength": _vendor_completeness(db, vendor),
        "counts": {
            "open_opportunities": len(visible),
            "invited_pending": pending_invites,
            "quotes": quote_counts,
            "quotes_total": sum(quote_counts.values()),
            "orders": po_counts,
            "orders_total": sum(po_counts.values()),
            "unread_notifications": _unread(db, auth.user.id),
        },
        "totals": {
            "awarded_value": money(awarded_total),
            "confirmed_payments": money(confirmed_payments),
            "pending_payments": money(pending_payments),
            "currency": "INR",
        },
        "action_items": {
            "pending_invitations": pending_invites,
            "orders_to_acknowledge": orders_to_acknowledge,
            "contracts_to_sign": contracts_to_sign,
            "milestones_in_progress": milestones_in_progress,
            "payments_to_confirm": payments_to_confirm,
        },
        "invitations": active_invites_list,
        "opportunities": opportunity_cards[:6],
        "orders_in_flight": [_order_card(db, po, side="vendor") for po in in_flight],
    }


# --------------------------------------------------------------------------- buyer analytics
def buyer_analytics(db: Session, auth) -> dict[str, Any]:
    org, _member = require_org(db, auth)
    request_service.expire_overdue_requests(db)

    reqs = list(db.execute(select(ProcurementRequest).where(ProcurementRequest.organisation_id == org.id)).scalars())
    by_status = {s.value: 0 for s in RequestStatus}
    for req in reqs:
        by_status[req.status.value] += 1
    published = [r for r in reqs if r.status != RequestStatus.DRAFT]
    awarded = [r for r in reqs if r.status == RequestStatus.AWARDED]
    closed_no_award = [r for r in reqs if r.status == RequestStatus.CANCELLED]
    decided = len(published) - len(closed_no_award)
    award_rate = round(len(awarded) / decided * 100, 1) if decided > 0 else None

    cycle_days: list[float] = []
    for req in awarded:
        if req.published_at and req.awarded_at:
            cycle_days.append((req.awarded_at - req.published_at).total_seconds() / 86400.0)
    avg_cycle_days = round(sum(cycle_days) / len(cycle_days), 1) if cycle_days else None

    request_ids = [r.id for r in reqs]
    quote_rows = []
    if request_ids:
        quote_rows = list(
            db.execute(
                select(Quotation.request_id, func.count(Quotation.id))
                .where(
                    Quotation.request_id.in_(request_ids),
                    Quotation.status != QuotationStatus.WITHDRAWN,
                )
                .group_by(Quotation.request_id)
            ).all()
        )
    quoted_request_count = len(quote_rows)
    total_quotes = sum(int(c) for _, c in quote_rows)
    avg_quotes = round(total_quotes / quoted_request_count, 1) if quoted_request_count else None
    response_rate = round(quoted_request_count / len(published) * 100, 1) if published else None

    pos = list(
        db.execute(
            select(PurchaseOrder, ProcurementRequest, Category)
            .join(ProcurementRequest, ProcurementRequest.id == PurchaseOrder.request_id)
            .join(Category, Category.id == ProcurementRequest.category_id)
            .where(
                PurchaseOrder.organisation_id == org.id,
                PurchaseOrder.status != PurchaseOrderStatus.CANCELLED,
            )
        ).all()
    )
    spend_by_category: dict[str, dict[str, Any]] = {}
    spend_by_vendor: dict[str, dict[str, Any]] = {}
    for po, _req, category in pos:
        cat_entry = spend_by_category.setdefault(
            str(category.id),
            {"category_id": str(category.id), "category": category.name, "orders": 0, "value": Decimal("0")},
        )
        cat_entry["orders"] += 1
        cat_entry["value"] += _dec(po.total_amount)
        vendor = db.get(Vendor, po.vendor_id)
        vendor_id = str(po.vendor_id)
        v_entry = spend_by_vendor.setdefault(
            vendor_id,
            {
                "vendor_id": vendor_id,
                "vendor_name": vendor.display_name if vendor else "Vendor",
                "orders": 0,
                "value": Decimal("0"),
            },
        )
        v_entry["orders"] += 1
        v_entry["value"] += _dec(po.total_amount)

    monthly_spend = _month_series([(po.created_at, _dec(po.total_amount)) for po, _req, _c in pos])

    # On-time milestone confirmation rate (real records only).
    milestones = list(
        db.execute(
            select(DeliveryMilestone)
            .join(PurchaseOrder, PurchaseOrder.id == DeliveryMilestone.purchase_order_id)
            .where(
                PurchaseOrder.organisation_id == org.id,
                PurchaseOrder.status != PurchaseOrderStatus.CANCELLED,
                DeliveryMilestone.confirmed_by_buyer_at.is_not(None),
                DeliveryMilestone.due_date.is_not(None),
            )
        ).scalars()
    )
    on_time = sum(
        1
        for m in milestones
        if m.completed_at is not None
        and m.confirmed_by_buyer_at is not None
        and m.completed_at.astimezone(UTC).date() <= m.due_date
    )
    on_time_rate = round(on_time / len(milestones) * 100, 1) if milestones else None

    reviews = list(
        db.execute(select(Review).where(Review.organisation_id == org.id).order_by(Review.created_at.desc())).scalars()
    )
    avg_rating = round(sum(r.rating for r in reviews) / len(reviews), 2) if reviews else None

    invoices = list(
        db.execute(
            select(Invoice).where(Invoice.organisation_id == org.id, Invoice.status != InvoiceStatus.CANCELLED)
        ).scalars()
    )
    invoiced_total = sum((_dec(i.total_amount) for i in invoices), Decimal("0"))
    paid_total = db.execute(
        select(func.coalesce(func.sum(Payment.amount), 0)).where(
            Payment.organisation_id == org.id, Payment.status.in_([PaymentStatus.RECORDED, PaymentStatus.CONFIRMED])
        )
    ).scalar_one()

    return {
        "generated_at": iso(utcnow()),
        "requests": {
            "by_status": by_status,
            "total": len(reqs),
            "published": len(published),
            "awarded": len(awarded),
            "award_rate_percent": award_rate,
            "average_days_to_award": avg_cycle_days,
        },
        "quotations": {
            "total_active": total_quotes,
            "requests_with_quotes": quoted_request_count,
            "average_per_quoted_request": avg_quotes,
            "response_rate_percent": response_rate,
        },
        "spend": {
            "awarded_total": money(sum((_dec(po.total_amount) for po, _r, _c in pos), Decimal("0"))),
            "invoiced_total": money(invoiced_total),
            "paid_total": money(paid_total),
            "currency": "INR",
            "by_category": sorted(
                [{**v, "value": money(v["value"])} for v in spend_by_category.values()],
                key=lambda x: x["value"] or 0,
                reverse=True,
            ),
            "by_vendor": sorted(
                [{**v, "value": money(v["value"])} for v in spend_by_vendor.values()],
                key=lambda x: x["value"] or 0,
                reverse=True,
            )[:8],
            "monthly": monthly_spend,
        },
        "delivery": {
            "confirmed_milestones": len(milestones),
            "on_time_milestones": on_time,
            "on_time_rate_percent": on_time_rate,
        },
        "reviews": {
            "count": len(reviews),
            "average_rating": avg_rating,
        },
        "zero_state_note": "Metrics are computed only from real records. Empty charts mean no activity has occurred yet.",
    }


# --------------------------------------------------------------------------- vendor analytics
def vendor_analytics(db: Session, auth) -> dict[str, Any]:
    vendor, _member = require_vendor(db, auth)
    quotes = list(db.execute(select(Quotation).where(Quotation.vendor_id == vendor.id)).scalars())
    quote_counts = {s.value: 0 for s in QuotationStatus}
    for q in quotes:
        quote_counts[q.status.value] += 1
    accepted = quote_counts.get(QuotationStatus.ACCEPTED.value, 0)
    not_selected = quote_counts.get(QuotationStatus.NOT_SELECTED.value, 0)
    decided = accepted + not_selected
    win_rate = round(accepted / decided * 100, 1) if decided else None

    pos = list(
        db.execute(
            select(PurchaseOrder, ProcurementRequest, Category)
            .join(ProcurementRequest, ProcurementRequest.id == PurchaseOrder.request_id)
            .join(Category, Category.id == ProcurementRequest.category_id)
            .where(PurchaseOrder.vendor_id == vendor.id, PurchaseOrder.status != PurchaseOrderStatus.CANCELLED)
        ).all()
    )
    awarded_total = sum((_dec(po.total_amount) for po, _r, _c in pos), Decimal("0"))
    monthly_awarded = _month_series([(po.created_at, _dec(po.total_amount)) for po, _r, _c in pos])

    by_category: dict[str, dict[str, Any]] = {}
    for po, _req, category in pos:
        entry = by_category.setdefault(
            str(category.id),
            {"category_id": str(category.id), "category": category.name, "orders": 0, "value": Decimal("0")},
        )
        entry["orders"] += 1
        entry["value"] += _dec(po.total_amount)
    quote_cat_counts = db.execute(
        select(ProcurementRequest.category_id, func.count(Quotation.id))
        .join(Quotation, Quotation.request_id == ProcurementRequest.id)
        .where(Quotation.vendor_id == vendor.id)
        .group_by(ProcurementRequest.category_id)
    ).all()
    cat_names = {c.id: c.name for c in db.execute(select(Category)).scalars()}
    category_performance: dict[str, dict[str, Any]] = {}
    for cid, count in quote_cat_counts:
        key = str(cid)
        category_performance[key] = {
            "category_id": key,
            "category": cat_names.get(cid, "Category"),
            "quotes_submitted": int(count),
            "orders_awarded": 0,
            "awarded_value": Decimal("0"),
        }
    for key, entry in by_category.items():
        target = category_performance.setdefault(
            key,
            {
                "category_id": key,
                "category": entry["category"],
                "quotes_submitted": 0,
                "orders_awarded": 0,
                "awarded_value": Decimal("0"),
            },
        )
        target["orders_awarded"] = entry["orders"]
        target["awarded_value"] = entry["value"]

    by_buyer: dict[str, dict[str, Any]] = {}
    for po, _req, _c in pos:
        org = db.get(Organisation, po.organisation_id)
        key = str(po.organisation_id)
        entry = by_buyer.setdefault(
            key,
            {
                "organisation_id": key,
                "organisation_name": org.name if org else "Buyer",
                "orders": 0,
                "value": Decimal("0"),
            },
        )
        entry["orders"] += 1
        entry["value"] += _dec(po.total_amount)

    invoiced_total = db.execute(
        select(func.coalesce(func.sum(Invoice.total_amount), 0)).where(
            Invoice.vendor_id == vendor.id, Invoice.status != InvoiceStatus.CANCELLED
        )
    ).scalar_one()
    confirmed_total = db.execute(
        select(func.coalesce(func.sum(Payment.amount), 0))
        .join(Invoice, Invoice.id == Payment.invoice_id)
        .where(Invoice.vendor_id == vendor.id, Payment.status == PaymentStatus.CONFIRMED)
    ).scalar_one()
    pending_total = db.execute(
        select(func.coalesce(func.sum(Payment.amount), 0))
        .join(Invoice, Invoice.id == Payment.invoice_id)
        .where(Invoice.vendor_id == vendor.id, Payment.status == PaymentStatus.RECORDED)
    ).scalar_one()

    po_counts = {s.value: 0 for s in PurchaseOrderStatus}
    for po, _r, _c in pos:
        po_counts[po.status.value] += 1
    # Cancelled POs are excluded above; include them for completeness if present.
    cancelled = int(
        db.execute(
            select(func.count(PurchaseOrder.id)).where(
                PurchaseOrder.vendor_id == vendor.id, PurchaseOrder.status == PurchaseOrderStatus.CANCELLED
            )
        ).scalar_one()
    )
    po_counts[PurchaseOrderStatus.CANCELLED.value] = cancelled

    milestones = list(
        db.execute(
            select(DeliveryMilestone)
            .join(PurchaseOrder, PurchaseOrder.id == DeliveryMilestone.purchase_order_id)
            .where(
                PurchaseOrder.vendor_id == vendor.id,
                PurchaseOrder.status != PurchaseOrderStatus.CANCELLED,
                DeliveryMilestone.confirmed_by_buyer_at.is_not(None),
                DeliveryMilestone.due_date.is_not(None),
            )
        ).scalars()
    )
    on_time = sum(
        1 for m in milestones if m.completed_at is not None and m.completed_at.astimezone(UTC).date() <= m.due_date
    )
    on_time_rate = round(on_time / len(milestones) * 100, 1) if milestones else None

    reviews = list(
        db.execute(select(Review).where(Review.vendor_id == vendor.id).order_by(Review.created_at.desc())).scalars()
    )
    avg_rating = round(sum(r.rating for r in reviews) / len(reviews), 2) if reviews else None

    return {
        "generated_at": iso(utcnow()),
        "vendor": {
            "id": str(vendor.id),
            "display_name": vendor.display_name,
            "verification_status": vendor.verification_status.value,
        },
        "quotations": {
            "by_status": quote_counts,
            "total": len(quotes),
            "awarded": accepted,
            "not_selected": not_selected,
            "win_rate_percent": win_rate,
            "win_rate_note": "Won / (won + not selected). Open quotations are excluded.",
        },
        "orders": {
            "by_status": po_counts,
            "total": sum(po_counts.values()),
            "awarded_value": money(awarded_total),
            "monthly_awarded": monthly_awarded,
        },
        "revenue": {
            "awarded_value": money(awarded_total),
            "invoiced_value": money(invoiced_total),
            "confirmed_payments": money(confirmed_total),
            "pending_payment_confirmation": money(pending_total),
            "currency": "INR",
        },
        "category_performance": sorted(
            [{**entry, "awarded_value": money(entry["awarded_value"])} for entry in category_performance.values()],
            key=lambda x: (x["awarded_value"] or 0, x["quotes_submitted"]),
            reverse=True,
        ),
        "top_buyers": sorted(
            [{**entry, "value": money(entry["value"])} for entry in by_buyer.values()],
            key=lambda x: x["value"] or 0,
            reverse=True,
        )[:6],
        "delivery": {
            "confirmed_milestones": len(milestones),
            "on_time_milestones": on_time,
            "on_time_rate_percent": on_time_rate,
        },
        "reviews": {
            "count": len(reviews),
            "average_rating": avg_rating,
            "recent": [
                {
                    "id": str(r.id),
                    "rating": r.rating,
                    "title": r.title,
                    "comment": r.comment,
                    "created_at": iso(r.created_at),
                }
                for r in reviews[:5]
            ],
        },
        "zero_state_note": "Metrics are computed only from real records. Empty charts mean no activity has occurred yet.",
    }
