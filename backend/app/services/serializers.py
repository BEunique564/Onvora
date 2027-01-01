"""Response serializers. Routers return plain dicts built by these helpers."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.data.categories import category_kind
from app.models.award import (
    Contract,
    Dispute,
    Invoice,
    Payment,
    PurchaseOrder,
    Review,
)
from app.models.core import Category, Organisation, OrganisationMember, User
from app.models.enums import VerificationStatus
from app.models.files import Document
from app.models.quotation import Quotation, QuotationItem
from app.models.request import ProcurementRequest, RequestSpecification
from app.models.vendor import (
    CatalogueItem,
    Vendor,
    VendorCategory,
    VendorServiceLocation,
    VendorVerification,
)
from app.services.access import permissions_for_user
from app.services.taxonomy import public_spec_template


def iso(value: datetime | date | None) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=UTC)
        return value.astimezone(UTC).isoformat().replace("+00:00", "Z")
    return value.isoformat()


def d(value: Any) -> float | None:
    if value is None:
        return None
    if isinstance(value, Decimal):
        return float(value)
    return float(value)


def money(value: Any) -> float | None:
    if value is None:
        return None
    return float(Decimal(str(value)).quantize(Decimal("0.01")))


def ev(value: Any) -> Any:
    """Return the string value of an enum or already-serialized value."""
    return value.value if hasattr(value, "value") else value


def user_dict(user: User, *, db: Session | None = None, include_permissions: bool = False) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "id": str(user.id),
        "email": user.email,
        "full_name": user.full_name,
        "phone": user.phone,
        "account_type": ev(user.account_type),
        "admin_scope": ev(user.admin_scope) if user.admin_scope else None,
        "is_active": user.is_active,
        "email_verified": user.email_verified,
        "phone_verified": user.phone_verified,
        "last_login_at": iso(user.last_login_at),
        "created_at": iso(user.created_at),
    }
    if include_permissions and db is not None:
        payload["permissions"] = permissions_for_user(db, user)
    return payload


def category_dict(category: Category) -> dict[str, Any]:
    return {
        "id": str(category.id),
        "slug": category.slug,
        "name": category.name,
        "description": category.description,
        "icon": category.icon,
        "default_unit": category.default_unit,
        "procurement_kind": category_kind(category.slug),
        "spec_template": public_spec_template(category),
    }


def org_dict(db: Session, org: Organisation) -> dict[str, Any]:
    from app.models.core import OrganisationCategory

    category_ids = [
        str(cid)
        for cid in db.execute(
            select(OrganisationCategory.category_id).where(OrganisationCategory.organisation_id == org.id)
        ).scalars()
    ]
    return {
        "id": str(org.id),
        "name": org.name,
        "legal_name": org.legal_name,
        "org_type": ev(org.org_type),
        "industry": org.industry,
        "business_size": ev(org.business_size),
        "gstin": org.gstin,
        "description": org.description,
        "address_line1": org.address_line1,
        "address_line2": org.address_line2,
        "city": org.city,
        "district": org.district,
        "state": org.state,
        "state_code": org.state_code,
        "pincode": org.pincode,
        "country": org.country,
        "contact_name": org.contact_name,
        "contact_email": org.contact_email,
        "contact_phone": org.contact_phone,
        "website": org.website,
        "onboarding_completed": org.onboarding_completed,
        "category_ids": category_ids,
        "created_at": iso(org.created_at),
    }


def member_dict(member: OrganisationMember, user: User) -> dict[str, Any]:
    return {
        "id": str(member.id),
        "user_id": str(user.id),
        "email": user.email,
        "full_name": user.full_name,
        "phone": user.phone,
        "role": ev(member.role),
        "status": ev(member.status),
        "joined_at": iso(member.joined_at),
        "last_login_at": iso(user.last_login_at),
    }


def catalogue_item_dict(item: CatalogueItem) -> dict[str, Any]:
    return {
        "id": str(item.id),
        "kind": ev(item.kind),
        "category_id": str(item.category_id),
        "name": item.name,
        "description": item.description,
        "unit": item.unit,
        "indicative_price": money(item.indicative_price),
        "currency": item.currency,
        "specifications": item.specifications or {},
        "is_active": item.is_active,
        "created_at": iso(item.created_at),
        "updated_at": iso(item.updated_at),
    }


def vendor_rating(db: Session, vendor_id: uuid.UUID) -> tuple[float | None, int]:
    row = db.execute(select(func.avg(Review.rating), func.count(Review.id)).where(Review.vendor_id == vendor_id)).one()
    avg, count = row
    return (round(float(avg), 2) if avg is not None else None, int(count))


def vendor_public_dict(
    db: Session,
    vendor: Vendor,
    *,
    include_categories: bool = True,
    include_rating: bool = True,
) -> dict[str, Any]:
    categories = []
    if include_categories:
        rows = db.execute(
            select(Category, VendorCategory.is_primary)
            .join(VendorCategory, VendorCategory.category_id == Category.id)
            .where(VendorCategory.vendor_id == vendor.id)
            .order_by(Category.name.asc())
        ).all()
        categories = [
            {"id": str(cat.id), "name": cat.name, "slug": cat.slug, "is_primary": bool(is_primary)}
            for cat, is_primary in rows
        ]
    locations = [
        {"id": str(loc.id), "city": loc.city, "state": loc.state, "state_code": loc.state_code, "country": loc.country}
        for loc in db.execute(
            select(VendorServiceLocation).where(VendorServiceLocation.vendor_id == vendor.id)
        ).scalars()
    ]
    rating_avg, rating_count = vendor_rating(db, vendor.id) if include_rating else (None, 0)
    completed_orders = int(
        db.execute(
            select(func.count(PurchaseOrder.id)).where(
                PurchaseOrder.vendor_id == vendor.id, PurchaseOrder.status == "completed"
            )
        ).scalar_one()
    )
    return {
        "id": str(vendor.id),
        "display_name": vendor.display_name,
        "legal_name": vendor.legal_name,
        "business_type": ev(vendor.business_type),
        "description": vendor.description,
        "city": vendor.city,
        "state": vendor.state,
        "state_code": vendor.state_code,
        "years_experience": vendor.years_experience,
        "website": vendor.website,
        "verification_status": ev(vendor.verification_status),
        "verified": vendor.verification_status == VerificationStatus.VERIFIED,
        "verification_expires_at": iso(vendor.verification_expires_at),
        "categories": categories,
        "locations": locations,
        "rating": {"average": rating_avg, "count": rating_count} if rating_count else None,
        "completed_orders": completed_orders,
        "delivery_capabilities": vendor.delivery_capabilities,
        "installation_capabilities": vendor.installation_capabilities,
        "warranty_support": vendor.warranty_support,
        "pricing_note": vendor.pricing_note,
        "contact_name": vendor.contact_name,
        "contact_email": vendor.contact_email,
        "contact_phone": vendor.contact_phone,
        "created_at": iso(vendor.created_at),
    }


def vendor_me_dict(db: Session, vendor: Vendor) -> dict[str, Any]:
    payload = vendor_public_dict(db, vendor)
    catalogue = [
        catalogue_item_dict(item)
        for item in db.execute(
            select(CatalogueItem).where(CatalogueItem.vendor_id == vendor.id).order_by(CatalogueItem.created_at.desc())
        ).scalars()
    ]
    verifications = [
        verification_dict(v)
        for v in db.execute(
            select(VendorVerification)
            .where(VendorVerification.vendor_id == vendor.id)
            .order_by(VendorVerification.created_at.desc())
        ).scalars()
    ]
    payload["catalogue"] = catalogue
    payload["verifications"] = verifications
    payload["onboarding_completed"] = vendor.onboarding_completed
    payload["owner_user_id"] = str(vendor.owner_user_id)
    return payload


def verification_dict(record: VendorVerification) -> dict[str, Any]:
    return {
        "id": str(record.id),
        "vendor_id": str(record.vendor_id),
        "document_type": ev(record.document_type),
        "document_number_masked": record.document_number_masked,
        "notes": record.notes,
        "document_id": str(record.document_id),
        "status": ev(record.status),
        "reviewer_id": str(record.reviewer_id) if record.reviewer_id else None,
        "reviewed_at": iso(record.reviewed_at),
        "outcome_reason": record.outcome_reason,
        "expires_at": iso(record.expires_at),
        "created_at": iso(record.created_at),
    }


def spec_dict(spec: RequestSpecification) -> dict[str, Any]:
    return {
        "id": str(spec.id),
        "name": spec.name,
        "value": spec.value,
        "unit": spec.unit,
        "is_required": spec.is_required,
        "source": ev(spec.source),
        "display_order": spec.display_order,
    }


def attachment_dict(doc: Document) -> dict[str, Any]:
    return {
        "id": str(doc.id),
        "filename": doc.filename,
        "content_type": doc.content_type,
        "extension": doc.extension,
        "size_bytes": doc.size_bytes,
        "kind": ev(doc.kind),
        "created_at": iso(doc.created_at),
        "download_url": f"/api/v1/documents/{doc.id}/link",
    }


def request_summary_dict(
    db: Session,
    req: ProcurementRequest,
    *,
    quote_count: int | None = None,
    include_budget: bool = True,
) -> dict[str, Any]:
    category = db.get(Category, req.category_id)
    org = db.get(Organisation, req.organisation_id)
    if quote_count is None:
        quote_count = int(
            db.execute(
                select(func.count(Quotation.id)).where(Quotation.request_id == req.id, Quotation.status != "withdrawn")
            ).scalar_one()
        )
    payload: dict[str, Any] = {
        "id": str(req.id),
        "reference_code": req.reference_code,
        "title": req.title,
        "request_type": ev(req.request_type),
        "procurement_kind": ev(req.procurement_kind),
        "category": {"id": str(category.id), "name": category.name, "slug": category.slug} if category else None,
        "description": req.description,
        "quantity": d(req.quantity),
        "unit": req.unit,
        "status": ev(req.status),
        "visibility": ev(req.visibility),
        "bidding_mode": ev(req.bidding_mode),
        "urgency": ev(req.urgency),
        "recurring": req.recurring,
        "delivery_location_city": req.delivery_location_city,
        "delivery_location_state": req.delivery_location_state,
        "delivery_location_state_code": req.delivery_location_state_code,
        "required_by_date": iso(req.required_by_date),
        "delivery_days": req.delivery_days,
        "quotation_deadline": iso(req.quotation_deadline),
        "published_at": iso(req.published_at),
        "closed_at": iso(req.closed_at),
        "awarded_at": iso(req.awarded_at),
        "created_at": iso(req.created_at),
        "updated_at": iso(req.updated_at),
        "quote_count": quote_count,
        "organisation": {"id": str(org.id), "name": org.name, "city": org.city} if org else None,
    }
    if include_budget:
        if ev(req.budget_visibility) == "hidden":
            payload["budget"] = {"visibility": "hidden", "min": None, "max": None}
        else:
            payload["budget"] = {
                "visibility": ev(req.budget_visibility),
                "min": money(req.budget_min),
                "max": money(req.budget_max),
                "currency": req.currency,
            }
    return payload


def quotation_item_dict(item: QuotationItem) -> dict[str, Any]:
    return {
        "id": str(item.id),
        "description": item.description,
        "unit": item.unit,
        "quantity": d(item.quantity),
        "unit_price": money(item.unit_price),
        "amount": money(item.amount),
        "display_order": item.display_order,
    }


def quotation_dict(
    db: Session,
    quote: Quotation,
    *,
    include_items: bool = True,
    include_vendor: bool = True,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "id": str(quote.id),
        "request_id": str(quote.request_id),
        "vendor_id": str(quote.vendor_id),
        "status": ev(quote.status),
        "version_number": quote.version_number,
        "currency": quote.currency,
        "items_subtotal": money(quote.items_subtotal),
        "negotiated_adjustment": money(quote.negotiated_adjustment),
        "subtotal": money(quote.subtotal),
        "tax_rate": d(quote.tax_rate),
        "tax_amount": money(quote.tax_amount),
        "transport_amount": money(quote.transport_amount),
        "installation_amount": money(quote.installation_amount),
        "other_charges_amount": money(quote.other_charges_amount),
        "other_charges_description": quote.other_charges_description,
        "total_amount": money(quote.total_amount),
        "delivery_days": quote.delivery_days,
        "warranty_months": quote.warranty_months,
        "warranty_terms": quote.warranty_terms,
        "payment_terms": quote.payment_terms,
        "validity_until": iso(quote.validity_until),
        "technical_proposal": quote.technical_proposal,
        "exclusions": quote.exclusions,
        "assumptions": quote.assumptions,
        "additional_conditions": quote.additional_conditions,
        "spec_compliance": quote.spec_compliance or [],
        "submitted_at": iso(quote.submitted_at),
        "revised_at": iso(quote.revised_at),
        "withdrawal_reason": quote.withdrawal_reason,
        "created_at": iso(quote.created_at),
        "updated_at": iso(quote.updated_at),
    }
    if include_items:
        items = db.execute(
            select(QuotationItem)
            .where(QuotationItem.quotation_id == quote.id)
            .order_by(QuotationItem.display_order.asc())
        ).scalars()
        payload["items"] = [quotation_item_dict(i) for i in items]
    else:
        payload["items"] = []
    if include_vendor:
        vendor = db.get(Vendor, quote.vendor_id)
        if vendor:
            payload["vendor"] = {
                "id": str(vendor.id),
                "display_name": vendor.display_name,
                "city": vendor.city,
                "state": vendor.state,
                "verification_status": ev(vendor.verification_status),
                "years_experience": vendor.years_experience,
            }
    return payload


def po_dict(db: Session, po: PurchaseOrder) -> dict[str, Any]:
    vendor = db.get(Vendor, po.vendor_id)
    org = db.get(Organisation, po.organisation_id)
    req = db.get(ProcurementRequest, po.request_id)
    return {
        "id": str(po.id),
        "po_number": po.po_number,
        "request_id": str(po.request_id),
        "quotation_id": str(po.quotation_id),
        "quotation_version": po.quotation_version,
        "organisation": {"id": str(org.id), "name": org.name} if org else None,
        "vendor": {"id": str(vendor.id), "display_name": vendor.display_name} if vendor else None,
        "request_title": req.title if req else None,
        "request_reference": req.reference_code if req else None,
        "currency": po.currency,
        "items_subtotal": money(po.items_subtotal),
        "negotiated_adjustment": money(po.negotiated_adjustment),
        "subtotal": money(po.subtotal),
        "tax_rate": d(po.tax_rate),
        "tax_amount": money(po.tax_amount),
        "transport_amount": money(po.transport_amount),
        "installation_amount": money(po.installation_amount),
        "other_charges_amount": money(po.other_charges_amount),
        "total_amount": money(po.total_amount),
        "delivery_days": po.delivery_days,
        "warranty_months": po.warranty_months,
        "warranty_terms": po.warranty_terms,
        "payment_terms": po.payment_terms,
        "exclusions": po.exclusions,
        "assumptions": po.assumptions,
        "terms": po.terms,
        "status": ev(po.status),
        "approved_at": iso(po.approved_at),
        "issued_at": iso(po.issued_at),
        "acknowledged_at": iso(po.acknowledged_at),
        "completed_at": iso(po.completed_at),
        "created_at": iso(po.created_at),
    }


def contract_dict(db: Session, contract: Contract, *, include_body: bool = True) -> dict[str, Any]:
    po = db.get(PurchaseOrder, contract.purchase_order_id)
    payload: dict[str, Any] = {
        "id": str(contract.id),
        "contract_number": contract.contract_number,
        "purchase_order_id": str(contract.purchase_order_id),
        "po_number": po.po_number if po else None,
        "request_id": str(contract.request_id),
        "title": contract.title,
        "version": contract.version,
        "status": ev(contract.status),
        "buyer_signed_at": iso(contract.buyer_signed_at),
        "vendor_signed_at": iso(contract.vendor_signed_at),
        "legal_disclaimer": contract.legal_disclaimer,
        "created_at": iso(contract.created_at),
        "updated_at": iso(contract.updated_at),
        "fully_signed": ev(contract.status) in {"active", "completed"},
    }
    if include_body:
        payload["body"] = contract.body
    return payload


def milestone_dict(milestone) -> dict[str, Any]:
    return {
        "id": str(milestone.id),
        "purchase_order_id": str(milestone.purchase_order_id),
        "title": milestone.title,
        "description": milestone.description,
        "sequence": milestone.sequence,
        "due_date": iso(milestone.due_date),
        "status": ev(milestone.status),
        "started_at": iso(milestone.started_at),
        "completed_at": iso(milestone.completed_at),
        "notes": milestone.notes,
        "confirmed_by_buyer_at": iso(milestone.confirmed_by_buyer_at),
    }


def payment_dict(payment: Payment) -> dict[str, Any]:
    return {
        "id": str(payment.id),
        "invoice_id": str(payment.invoice_id),
        "amount": money(payment.amount),
        "currency": payment.currency,
        "status": ev(payment.status),
        "method": payment.method,
        "reference": payment.reference,
        "notes": payment.notes,
        "recorded_by": str(payment.recorded_by) if payment.recorded_by else None,
        "recorded_at": iso(payment.recorded_at),
        "confirmed_at": iso(payment.confirmed_at),
    }


def invoice_dict(db: Session, invoice: Invoice, *, include_payments: bool = True) -> dict[str, Any]:
    payments = []
    if include_payments:
        payments = [
            payment_dict(p)
            for p in db.execute(
                select(Payment).where(Payment.invoice_id == invoice.id).order_by(Payment.recorded_at.asc())
            ).scalars()
        ]
    paid = sum(
        (
            Decimal(str(p.amount))
            for p in db.execute(select(Payment).where(Payment.invoice_id == invoice.id)).scalars()
            if ev(p.status) in {"recorded", "confirmed"}
        ),
        Decimal("0"),
    )
    balance = max(Decimal(str(invoice.total_amount)) - paid, Decimal("0"))
    return {
        "id": str(invoice.id),
        "invoice_number": invoice.invoice_number,
        "purchase_order_id": str(invoice.purchase_order_id),
        "organisation_id": str(invoice.organisation_id),
        "vendor_id": str(invoice.vendor_id),
        "currency": invoice.currency,
        "subtotal": money(invoice.subtotal),
        "tax_rate": d(invoice.tax_rate),
        "tax_amount": money(invoice.tax_amount),
        "total_amount": money(invoice.total_amount),
        "status": ev(invoice.status),
        "issued_at": iso(invoice.issued_at),
        "due_date": iso(invoice.due_date),
        "notes": invoice.notes,
        "amount_paid": money(paid),
        "balance_due": money(balance),
        "payments": payments,
    }


def review_dict(review: Review) -> dict[str, Any]:
    return {
        "id": str(review.id),
        "purchase_order_id": str(review.purchase_order_id),
        "request_id": str(review.request_id),
        "vendor_id": str(review.vendor_id),
        "rating": review.rating,
        "title": review.title,
        "comment": review.comment,
        "created_at": iso(review.created_at),
    }


def dispute_dict(db: Session, dispute: Dispute) -> dict[str, Any]:
    org = db.get(Organisation, dispute.organisation_id)
    vendor = db.get(Vendor, dispute.vendor_id)
    po = db.get(PurchaseOrder, dispute.purchase_order_id) if dispute.purchase_order_id else None
    return {
        "id": str(dispute.id),
        "reference": dispute.reference,
        "request_id": str(dispute.request_id),
        "purchase_order_id": str(dispute.purchase_order_id) if dispute.purchase_order_id else None,
        "po_number": po.po_number if po else None,
        "organisation_id": str(dispute.organisation_id),
        "organisation_name": org.name if org else None,
        "vendor_id": str(dispute.vendor_id),
        "vendor_name": vendor.display_name if vendor else None,
        "raised_by_party": dispute.raised_by_party,
        "category": dispute.category,
        "title": dispute.title,
        "description": dispute.description,
        "status": ev(dispute.status),
        "resolution": dispute.resolution,
        "resolved_at": iso(dispute.resolved_at),
        "created_at": iso(dispute.created_at),
        "updated_at": iso(dispute.updated_at),
    }


def order_detail_dict(db: Session, po: PurchaseOrder) -> dict[str, Any]:
    from app.models.award import DeliveryMilestone

    contract = db.execute(select(Contract).where(Contract.purchase_order_id == po.id)).scalar_one_or_none()
    milestones = [
        milestone_dict(m)
        for m in db.execute(
            select(DeliveryMilestone)
            .where(DeliveryMilestone.purchase_order_id == po.id)
            .order_by(DeliveryMilestone.sequence.asc())
        ).scalars()
    ]
    invoices = [
        invoice_dict(db, inv)
        for inv in db.execute(
            select(Invoice).where(Invoice.purchase_order_id == po.id).order_by(Invoice.issued_at.desc())
        ).scalars()
    ]
    review = db.execute(select(Review).where(Review.purchase_order_id == po.id)).scalar_one_or_none()
    dispute = (
        db.execute(select(Dispute).where(Dispute.purchase_order_id == po.id).order_by(Dispute.created_at.desc()))
        .scalars()
        .first()
    )
    quote = db.get(Quotation, po.quotation_id)
    items = []
    if quote:
        items = [
            quotation_item_dict(i)
            for i in db.execute(
                select(QuotationItem)
                .where(QuotationItem.quotation_id == quote.id)
                .order_by(QuotationItem.display_order.asc())
            ).scalars()
        ]
    return {
        "purchase_order": po_dict(db, po),
        "items": items,
        "contract": contract_dict(db, contract) if contract else None,
        "milestones": milestones,
        "invoices": invoices,
        "review": review_dict(review) if review else None,
        "dispute": dispute_dict(db, dispute) if dispute else None,
    }
