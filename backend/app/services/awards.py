"""Award, purchase order, contract, milestone, invoice, payment, review and dispute services."""

from __future__ import annotations

import uuid
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.clock import utcnow
from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from app.core.money import money as to_money
from app.core.refs import generate_reference
from app.models.award import (
    Contract,
    ContractVersion,
    DeliveryMilestone,
    Dispute,
    Invoice,
    Payment,
    PurchaseOrder,
    Review,
)
from app.models.core import Organisation, OrganisationMember
from app.models.enums import (
    ContractStatus,
    DisputeStatus,
    InvoiceStatus,
    MilestoneStatus,
    NotificationType,
    OrgMemberRole,
    PaymentStatus,
    PurchaseOrderStatus,
    QuotationStatus,
    RequestStatus,
)
from app.models.quotation import CounterOffer, Quotation
from app.models.request import ProcurementRequest, RequestSpecification
from app.models.vendor import Vendor, VendorMember
from app.schemas.procurement import (
    AwardIn,
    DisputeCreateIn,
    InvoiceCreateIn,
    MilestoneUpdateIn,
    PaymentRecordIn,
    ReviewCreateIn,
)
from app.services.access import (
    AuthContext,
    get_org_for_user,
    get_owned_request_else_404,
    require_org,
    require_org_admin,
    require_vendor,
)
from app.services.audit import log_audit
from app.services.notifications import notify_org_admins, notify_vendor_members

LEGAL_DISCLAIMER = (
    "This document is a system-generated procurement record for documentation purposes only. "
    "It is not legal advice and does not replace a formally executed contract reviewed by qualified counsel."
)


# --------------------------------------------------------------------------- reference helpers
def _unique_ref(db: Session, model, column, prefix: str) -> str:
    for _ in range(10):
        code = generate_reference(prefix, 8)
        if not db.execute(select(model.id).where(column == code)).first():
            return code
    raise RuntimeError("Could not allocate a unique reference")


def _vendor_admin_member(db: Session, vendor_id: uuid.UUID, user_id: uuid.UUID) -> VendorMember | None:
    return db.execute(
        select(VendorMember).where(VendorMember.vendor_id == vendor_id, VendorMember.user_id == user_id)
    ).scalar_one_or_none()


def _buyer_member(db: Session, auth: AuthContext, org_id: uuid.UUID) -> OrganisationMember | None:
    found = get_org_for_user(db, auth.user.id)
    if not found or found[0].id != org_id:
        return None
    return found[1]


# --------------------------------------------------------------------------- contract text
def _render_contract_body(
    *,
    contract_number: str,
    org: Organisation,
    vendor: Vendor,
    request: ProcurementRequest,
    po: PurchaseOrder,
    specs: list[RequestSpecification],
    due_date: date,
    category_name: str = "",
) -> str:
    lines = [
        f"PROCUREMENT AGREEMENT — {contract_number}",
        "",
        "This Agreement is made between:",
        f"  Buyer: {org.legal_name or org.name}, {org.address_line1}, {org.city}, {org.state} {org.pincode}"
        + (f", GSTIN {org.gstin}" if org.gstin else ""),
        f"  Vendor: {vendor.legal_name}, {vendor.address_line1}, {vendor.city}, {vendor.state} {vendor.pincode}"
        + (f", GSTIN {vendor.gstin}" if vendor.gstin else ""),
        "",
        "1. SCOPE",
        f"   Request: {request.title} ({request.reference_code})",
        f"   Quantity: {Decimal(str(request.quantity)).normalize()} {request.unit}",
        f"   Category: {category_name}",
        f"   Description: {request.description}",
    ]
    if specs:
        lines.append("   Technical specifications:")
        for spec in specs:
            value = spec.value or "(as stated in request)"
            lines.append(f"     - {spec.name}: {value}")
    lines += [
        "",
        "2. COMMERCIAL TERMS",
        f"   Purchase Order: {po.po_number} (quotation version {po.quotation_version})",
        f"   Items taxable value: {po.currency} {Decimal(str(po.items_subtotal)):,.2f}",
        f"   Negotiated adjustment: {po.currency} {Decimal(str(po.negotiated_adjustment)):,.2f}",
        f"   Taxable subtotal: {po.currency} {Decimal(str(po.subtotal)):,.2f}",
        f"   GST ({Decimal(str(po.tax_rate)):g}%): {po.currency} {Decimal(str(po.tax_amount)):,.2f}",
        f"   Transport: {po.currency} {Decimal(str(po.transport_amount)):,.2f}; Installation: {po.currency} {Decimal(str(po.installation_amount)):,.2f}; Other charges: {po.currency} {Decimal(str(po.other_charges_amount)):,.2f}",
        f"   Total contract value: {po.currency} {Decimal(str(po.total_amount)):,.2f}",
        f"   Payment terms: {po.payment_terms or 'As agreed between the parties in writing.'}",
        "",
        "3. DELIVERY & WARRANTY",
        f"   Delivery / completion period: {po.delivery_days} day(s) from the purchase order date.",
        f"   Target completion date: {due_date.isoformat()}.",
        f"   Warranty: {po.warranty_terms or (str(po.warranty_months) + ' month(s)') if po.warranty_months else (po.warranty_terms or 'As stated in the quotation.')}",
        "",
        "4. EXCLUSIONS & ASSUMPTIONS",
        f"   Exclusions: {po.exclusions or 'None stated in the quotation.'}",
        f"   Assumptions: {po.assumptions or 'None stated in the quotation.'}",
        "",
        "5. MILESTONES, INVOICING & ACCEPTANCE",
        "   Delivery milestones are tracked in ONVORA. The vendor marks milestones complete and the buyer confirms receipt.",
        "   Invoices are raised against the purchase order and payments are recorded by the buyer and confirmed by the vendor.",
        "   A review may be submitted by the buyer after the order is completed.",
        "",
        "6. DISPUTES",
        "   Either party may raise a dispute in ONVORA. Disputes are reviewed by ONVORA support and do not automatically suspend obligations.",
        "",
        "7. SIGNATURES",
        f"   Buyer: {org.contact_name} ({org.contact_email}) — electronic acceptance recorded in ONVORA with timestamp and audit trail.",
        f"   Vendor: {vendor.contact_name} ({vendor.contact_email}) — electronic acceptance recorded in ONVORA with timestamp and audit trail.",
        "",
        LEGAL_DISCLAIMER,
    ]
    return "\n".join(lines)


# --------------------------------------------------------------------------- award
def award_request(
    db: Session, auth: AuthContext, request_id: uuid.UUID, data: AwardIn, *, commit: bool = True
) -> tuple[ProcurementRequest, PurchaseOrder, Contract]:
    org, _member = require_org_admin(db, auth, "request.award")
    req = get_owned_request_else_404(db, org.id, request_id)
    if req.status not in {RequestStatus.OPEN, RequestStatus.UNDER_REVIEW, RequestStatus.EXPIRED}:
        raise ConflictError("This request cannot be awarded in its current state", code="REQUEST_NOT_AWARDABLE")
    quote = db.get(Quotation, data.quotation_id)
    if not quote or quote.request_id != req.id:
        raise NotFoundError("Quotation not found for this request")
    if quote.status not in {
        QuotationStatus.SUBMITTED,
        QuotationStatus.CLARIFICATION_REQUESTED,
        QuotationStatus.REVISED,
    }:
        raise ValidationError("Only an active submitted quotation can be awarded", code="QUOTE_NOT_ELIGIBLE")
    existing_po = db.execute(select(PurchaseOrder).where(PurchaseOrder.request_id == req.id)).scalar_one_or_none()
    if existing_po:
        raise ConflictError("A purchase order already exists for this request", code="ALREADY_AWARDED")
    now = utcnow()
    vendor = db.get(Vendor, quote.vendor_id)
    if not vendor:
        raise NotFoundError("Vendor not found")
    po_number = _unique_ref(db, PurchaseOrder, PurchaseOrder.po_number, "PO")
    contract_number = _unique_ref(db, Contract, Contract.contract_number, "CTR")

    # Lock/reject competing quotes and pending offers.
    other_quotes = list(
        db.execute(select(Quotation).where(Quotation.request_id == req.id, Quotation.id != quote.id)).scalars()
    )
    for other in other_quotes:
        if other.status in {
            QuotationStatus.SUBMITTED,
            QuotationStatus.CLARIFICATION_REQUESTED,
            QuotationStatus.REVISED,
        }:
            other.status = QuotationStatus.NOT_SELECTED
    for pending in db.execute(
        select(CounterOffer).where(
            CounterOffer.quotation_id.in_([quote.id, *[o.id for o in other_quotes]]), CounterOffer.status == "pending"
        )
    ).scalars():
        pending.status = "superseded" if pending.quotation_id == quote.id else "declined"
        pending.responded_at = now

    quote.status = QuotationStatus.ACCEPTED
    req.status = RequestStatus.AWARDED
    req.awarded_at = now
    req.closed_at = now
    req.awarded_quotation_id = quote.id

    terms = (
        f"Awarded against quotation v{quote.version_number} on {now.strftime('%d %b %Y')}. "
        f"Buyer notes: {(data.notes or '').strip() or 'None'}."
    )
    po = PurchaseOrder(
        po_number=po_number,
        organisation_id=org.id,
        vendor_id=vendor.id,
        request_id=req.id,
        quotation_id=quote.id,
        quotation_version=quote.version_number,
        currency=quote.currency,
        items_subtotal=quote.items_subtotal,
        negotiated_adjustment=quote.negotiated_adjustment,
        subtotal=quote.subtotal,
        tax_rate=quote.tax_rate,
        tax_amount=quote.tax_amount,
        transport_amount=quote.transport_amount,
        installation_amount=quote.installation_amount,
        other_charges_amount=quote.other_charges_amount,
        total_amount=quote.total_amount,
        delivery_days=quote.delivery_days,
        warranty_months=quote.warranty_months,
        warranty_terms=quote.warranty_terms,
        payment_terms=quote.payment_terms,
        exclusions=quote.exclusions,
        assumptions=quote.assumptions,
        terms=terms,
        status=PurchaseOrderStatus.ISSUED,
        created_by=auth.user.id,
        approved_by=auth.user.id,
        approved_at=now,
        issued_at=now,
    )
    db.add(po)
    db.flush()

    specs = list(
        db.execute(
            select(RequestSpecification)
            .where(RequestSpecification.request_id == req.id)
            .order_by(RequestSpecification.display_order.asc())
        ).scalars()
    )
    due_date = (now + timedelta(days=quote.delivery_days)).date()
    contract = Contract(
        contract_number=contract_number,
        organisation_id=org.id,
        vendor_id=vendor.id,
        request_id=req.id,
        purchase_order_id=po.id,
        title=f"Procurement Agreement — {req.title}"[:240],
        body="",
        version=1,
        status=ContractStatus.PENDING_SIGNATURE,
        legal_disclaimer=LEGAL_DISCLAIMER,
        created_by=auth.user.id,
    )
    from app.models.core import Category

    category = db.get(Category, req.category_id) if req.category_id else None
    contract.body = _render_contract_body(
        contract_number=contract_number,
        org=org,
        vendor=vendor,
        request=req,
        po=po,
        specs=specs,
        due_date=due_date,
        category_name=category.name if category else "",
    )
    db.add(contract)
    db.flush()
    db.add(ContractVersion(contract_id=contract.id, version=1, body=contract.body, created_by=auth.user.id))
    db.add(
        DeliveryMilestone(
            purchase_order_id=po.id,
            request_id=req.id,
            title="Delivery / completion",
            description=f"Deliver {Decimal(str(req.quantity)).normalize()} {req.unit} of {req.title} as per the awarded quotation and contract.",
            sequence=1,
            due_date=due_date,
            status=MilestoneStatus.PENDING,
        )
    )
    db.flush()

    log_audit(
        db,
        action="request.awarded",
        entity_type="procurement_request",
        entity_id=req.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        vendor_id=vendor.id,
        meta={
            "quotation_id": str(quote.id),
            "po_number": po_number,
            "total_amount": str(quote.total_amount),
            "notes": (data.notes or "")[:500],
        },
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    log_audit(
        db,
        action="purchase_order.issued",
        entity_type="purchase_order",
        entity_id=po.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        vendor_id=vendor.id,
        meta={"po_number": po_number, "contract_number": contract_number},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    notify_vendor_members(
        db,
        vendor.id,
        type=NotificationType.AWARD,
        title="Congratulations — you have been awarded",
        body=f'{org.name} awarded "{req.title}" ({req.reference_code}) to you. Purchase order {po_number} has been issued.',
        link=f"/vendor/orders/{po.id}",
        entity_type="purchase_order",
        entity_id=po.id,
        exclude_user_id=auth.user.id,
    )
    for other in other_quotes:
        if other.status == QuotationStatus.NOT_SELECTED:
            notify_vendor_members(
                db,
                other.vendor_id,
                type=NotificationType.QUOTATION,
                title="Quotation not selected",
                body=f'Your quotation for "{req.title}" ({req.reference_code}) was not selected this time.',
                link=f"/vendor/opportunities/{req.id}",
                entity_type="procurement_request",
                entity_id=req.id,
            )
    notify_org_admins(
        db,
        org.id,
        type=NotificationType.AWARD,
        title="Award confirmed",
        body=f'"{req.title}" was awarded to {vendor.display_name}. PO {po_number} is ready.',
        link=f"/orders/{po.id}",
        entity_type="purchase_order",
        entity_id=po.id,
        exclude_user_id=auth.user.id,
    )
    if commit:
        db.commit()
        db.refresh(po)
        db.refresh(contract)
        db.refresh(req)
    else:
        db.flush()
    return req, po, contract


# --------------------------------------------------------------------------- order access
def get_order_for_party(
    db: Session, auth: AuthContext, po_id: uuid.UUID, *, write: bool = False
) -> tuple[PurchaseOrder, str, OrganisationMember | VendorMember]:
    po = db.get(PurchaseOrder, po_id)
    if not po:
        raise NotFoundError("Order not found")
    if auth.user.account_type.value == "buyer":
        member = _buyer_member(db, auth, po.organisation_id)
        if member:
            if write and member.role != OrgMemberRole.ORG_ADMIN:
                raise ForbiddenError("Only an organisation administrator can perform this action")
            return po, "buyer", member
    elif auth.user.account_type.value == "vendor":
        vm = _vendor_admin_member(db, po.vendor_id, auth.user.id)
        if vm:
            return po, "vendor", vm
    raise NotFoundError("Order not found")


def acknowledge_order(db: Session, auth: AuthContext, po_id: uuid.UUID) -> PurchaseOrder:
    vendor, _member = require_vendor(db, auth, "order.acknowledge")
    po = db.get(PurchaseOrder, po_id)
    if not po or po.vendor_id != vendor.id:
        raise NotFoundError("Order not found")
    if po.status != PurchaseOrderStatus.ISSUED:
        raise ConflictError(
            "This purchase order has already been acknowledged or closed", code="ORDER_NOT_ACKNOWLEDGEABLE"
        )
    now = utcnow()
    po.status = PurchaseOrderStatus.ACKNOWLEDGED
    po.acknowledged_at = now
    po.acknowledged_by = auth.user.id
    log_audit(
        db,
        action="purchase_order.acknowledged",
        entity_type="purchase_order",
        entity_id=po.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=po.organisation_id,
        vendor_id=vendor.id,
        meta={"po_number": po.po_number},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    notify_org_admins(
        db,
        po.organisation_id,
        type=NotificationType.ORDER,
        title="Purchase order acknowledged",
        body=f"{vendor.display_name} acknowledged {po.po_number}. You can now review and sign the contract.",
        link=f"/orders/{po.id}",
        entity_type="purchase_order",
        entity_id=po.id,
        exclude_user_id=auth.user.id,
    )
    db.commit()
    db.refresh(po)
    return po


def sign_contract(db: Session, auth: AuthContext, contract_id: uuid.UUID) -> Contract:
    contract = db.get(Contract, contract_id)
    if not contract:
        raise NotFoundError("Contract not found")
    po = db.get(PurchaseOrder, contract.purchase_order_id)
    if not po:
        raise NotFoundError("Contract not found")
    side: str
    if auth.user.account_type.value == "buyer":
        member = _buyer_member(db, auth, contract.organisation_id)
        if not member:
            raise NotFoundError("Contract not found")
        if member.role != OrgMemberRole.ORG_ADMIN:
            raise ForbiddenError("Only an organisation administrator can sign contracts")
        side = "buyer"
    elif auth.user.account_type.value == "vendor":
        if not _vendor_admin_member(db, contract.vendor_id, auth.user.id):
            raise NotFoundError("Contract not found")
        side = "vendor"
    else:
        raise NotFoundError("Contract not found")
    if contract.status in {ContractStatus.ACTIVE, ContractStatus.COMPLETED}:
        raise ConflictError("This contract is already fully signed", code="CONTRACT_ALREADY_ACTIVE")
    if contract.status == ContractStatus.TERMINATED:
        raise ConflictError("This contract has been terminated", code="CONTRACT_TERMINATED")
    now = utcnow()
    if side == "buyer":
        if contract.buyer_signed_at:
            raise ConflictError("You have already signed this contract", code="ALREADY_SIGNED")
        contract.buyer_signed_by = auth.user.id
        contract.buyer_signed_at = now
        if contract.vendor_signed_at:
            contract.status = ContractStatus.ACTIVE
        else:
            contract.status = ContractStatus.SIGNED_BUYER
    else:
        if contract.vendor_signed_at:
            raise ConflictError("You have already signed this contract", code="ALREADY_SIGNED")
        contract.vendor_signed_by = auth.user.id
        contract.vendor_signed_at = now
        if contract.buyer_signed_at or contract.status == ContractStatus.SIGNED_BUYER:
            contract.status = ContractStatus.ACTIVE
    log_audit(
        db,
        action="contract.signed",
        entity_type="contract",
        entity_id=contract.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=contract.organisation_id,
        vendor_id=contract.vendor_id,
        meta={"party": side, "status": contract.status.value},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    if side == "buyer":
        notify_vendor_members(
            db,
            contract.vendor_id,
            type=NotificationType.ORDER,
            title="Buyer signed the contract",
            body=f"{contract.contract_number} for {po.po_number} has been signed by the buyer."
            + (
                " The contract is now active."
                if contract.status == ContractStatus.ACTIVE
                else " Please review and sign."
            ),
            link=f"/vendor/orders/{po.id}",
            entity_type="contract",
            entity_id=contract.id,
        )
    else:
        notify_org_admins(
            db,
            contract.organisation_id,
            type=NotificationType.ORDER,
            title="Vendor signed the contract",
            body=f"{contract.contract_number} for {po.po_number} has been signed by the vendor."
            + (
                " The contract is now active."
                if contract.status == ContractStatus.ACTIVE
                else " Please review and sign."
            ),
            link=f"/orders/{po.id}",
            entity_type="contract",
            entity_id=contract.id,
            exclude_user_id=auth.user.id,
        )
    if contract.status == ContractStatus.ACTIVE:
        log_audit(
            db,
            action="contract.activated",
            entity_type="contract",
            entity_id=contract.id,
            actor_user_id=auth.user.id,
            actor_role=auth.role_label,
            organisation_id=contract.organisation_id,
            vendor_id=contract.vendor_id,
            meta={"contract_number": contract.contract_number},
            ip_address=auth.ip_address,
            user_agent=auth.user_agent,
        )
    db.commit()
    db.refresh(contract)
    return contract


# --------------------------------------------------------------------------- milestones
def add_milestone(
    db: Session, auth: AuthContext, po_id: uuid.UUID, *, title: str, description: str | None, due_date: date | None
) -> DeliveryMilestone:
    po, _side, _member = get_order_for_party(db, auth, po_id, write=True)
    if po.status in {PurchaseOrderStatus.COMPLETED, PurchaseOrderStatus.CANCELLED}:
        raise ConflictError("Cannot add milestones to a closed order", code="ORDER_CLOSED")
    if due_date is not None and due_date < utcnow().date():
        raise ValidationError("Milestone due date cannot be in the past")
    current_max = db.execute(
        select(func.max(DeliveryMilestone.sequence)).where(DeliveryMilestone.purchase_order_id == po.id)
    ).scalar_one()
    milestone = DeliveryMilestone(
        purchase_order_id=po.id,
        request_id=po.request_id,
        title=title.strip(),
        description=(description or "").strip() or None,
        sequence=(current_max or 0) + 1,
        due_date=due_date,
        status=MilestoneStatus.PENDING,
    )
    db.add(milestone)
    db.flush()
    log_audit(
        db,
        action="milestone.created",
        entity_type="delivery_milestone",
        entity_id=milestone.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=po.organisation_id,
        vendor_id=po.vendor_id,
        meta={"purchase_order_id": str(po.id), "title": milestone.title},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(milestone)
    return milestone


def update_milestone(
    db: Session, auth: AuthContext, milestone_id: uuid.UUID, data: MilestoneUpdateIn
) -> DeliveryMilestone:
    vendor, _member = require_vendor(db, auth, "milestone.update")
    milestone = db.get(DeliveryMilestone, milestone_id)
    if not milestone:
        raise NotFoundError("Milestone not found")
    po = db.get(PurchaseOrder, milestone.purchase_order_id)
    if not po or po.vendor_id != vendor.id:
        raise NotFoundError("Milestone not found")
    if po.status in {PurchaseOrderStatus.COMPLETED, PurchaseOrderStatus.CANCELLED}:
        raise ConflictError("This order is closed", code="ORDER_CLOSED")
    now = utcnow()
    if data.status == "in_progress":
        if milestone.status != MilestoneStatus.PENDING:
            raise ConflictError("Only a pending milestone can be started", code="INVALID_MILESTONE_TRANSITION")
        milestone.status = MilestoneStatus.IN_PROGRESS
        milestone.started_at = now
    elif data.status == "completed":
        if milestone.status == MilestoneStatus.COMPLETED:
            raise ConflictError("This milestone is already marked complete", code="MILESTONE_ALREADY_COMPLETED")
        if milestone.status == MilestoneStatus.PENDING:
            milestone.started_at = milestone.started_at or now
        milestone.status = MilestoneStatus.COMPLETED
        milestone.completed_at = now
    if data.notes is not None:
        milestone.notes = data.notes.strip() or None
    milestone.marked_by = auth.user.id
    log_audit(
        db,
        action="milestone.updated",
        entity_type="delivery_milestone",
        entity_id=milestone.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=po.organisation_id,
        vendor_id=vendor.id,
        meta={"status": milestone.status.value, "po_number": po.po_number},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    if milestone.status == MilestoneStatus.COMPLETED:
        notify_org_admins(
            db,
            po.organisation_id,
            type=NotificationType.ORDER,
            title="Milestone marked complete",
            body=f'{vendor.display_name} marked "{milestone.title}" complete for {po.po_number}. Please review and confirm receipt.',
            link=f"/orders/{po.id}",
            entity_type="delivery_milestone",
            entity_id=milestone.id,
        )
    db.commit()
    db.refresh(milestone)
    return milestone


def confirm_milestone(db: Session, auth: AuthContext, milestone_id: uuid.UUID) -> DeliveryMilestone:
    milestone = db.get(DeliveryMilestone, milestone_id)
    if not milestone:
        raise NotFoundError("Milestone not found")
    po = db.get(PurchaseOrder, milestone.purchase_order_id)
    if not po:
        raise NotFoundError("Milestone not found")
    org, member = require_org(db, auth, "milestone.confirm")
    if org.id != po.organisation_id:
        raise NotFoundError("Milestone not found")
    if member.role != OrgMemberRole.ORG_ADMIN:
        raise ForbiddenError("Only an organisation administrator can confirm delivery milestones")
    if po.status in {PurchaseOrderStatus.COMPLETED, PurchaseOrderStatus.CANCELLED}:
        raise ConflictError("This order is already closed", code="ORDER_CLOSED")
    if milestone.status != MilestoneStatus.COMPLETED:
        raise ConflictError("The vendor has not marked this milestone complete yet", code="MILESTONE_NOT_COMPLETED")
    if milestone.confirmed_by_buyer_at:
        raise ConflictError("This milestone has already been confirmed", code="MILESTONE_ALREADY_CONFIRMED")
    now = utcnow()
    milestone.confirmed_by_buyer_at = now
    milestone.confirmed_by = auth.user.id
    log_audit(
        db,
        action="milestone.confirmed",
        entity_type="delivery_milestone",
        entity_id=milestone.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=po.organisation_id,
        vendor_id=po.vendor_id,
        meta={"po_number": po.po_number, "title": milestone.title},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    all_milestones = list(
        db.execute(select(DeliveryMilestone).where(DeliveryMilestone.purchase_order_id == po.id)).scalars()
    )
    if all_milestones and all(
        m.status == MilestoneStatus.COMPLETED and m.confirmed_by_buyer_at for m in all_milestones
    ):
        if po.status != PurchaseOrderStatus.COMPLETED:
            po.status = PurchaseOrderStatus.COMPLETED
            po.completed_at = now
            contract = db.execute(select(Contract).where(Contract.purchase_order_id == po.id)).scalar_one_or_none()
            if contract and contract.status == ContractStatus.ACTIVE:
                contract.status = ContractStatus.COMPLETED
            log_audit(
                db,
                action="purchase_order.completed",
                entity_type="purchase_order",
                entity_id=po.id,
                actor_user_id=auth.user.id,
                actor_role=auth.role_label,
                organisation_id=po.organisation_id,
                vendor_id=po.vendor_id,
                meta={"po_number": po.po_number},
                ip_address=auth.ip_address,
                user_agent=auth.user_agent,
            )
            notify_vendor_members(
                db,
                po.vendor_id,
                type=NotificationType.ORDER,
                title="Order completed",
                body=f"All milestones for {po.po_number} have been confirmed. The order is now complete.",
                link=f"/vendor/orders/{po.id}",
                entity_type="purchase_order",
                entity_id=po.id,
            )
            notify_org_admins(
                db,
                po.organisation_id,
                type=NotificationType.ORDER,
                title="Order completed",
                body=f"{po.po_number} is complete. You can now leave a review for the vendor.",
                link=f"/orders/{po.id}",
                entity_type="purchase_order",
                entity_id=po.id,
                exclude_user_id=auth.user.id,
            )
    db.commit()
    db.refresh(milestone)
    return milestone


# --------------------------------------------------------------------------- invoices & payments
def _recompute_invoice_status(db: Session, invoice: Invoice) -> None:
    payments = list(db.execute(select(Payment).where(Payment.invoice_id == invoice.id)).scalars())
    confirmed = sum((Decimal(str(p.amount)) for p in payments if p.status == PaymentStatus.CONFIRMED), Decimal("0"))
    recorded = sum((Decimal(str(p.amount)) for p in payments if p.status == PaymentStatus.RECORDED), Decimal("0"))
    total = Decimal(str(invoice.total_amount))
    if confirmed >= total and total > 0:
        invoice.status = InvoiceStatus.PAID
    elif confirmed + recorded > 0:
        invoice.status = InvoiceStatus.PARTIALLY_PAID
    else:
        invoice.status = InvoiceStatus.ISSUED


def create_invoice(db: Session, auth: AuthContext, po_id: uuid.UUID, data: InvoiceCreateIn) -> Invoice:
    vendor, _member = require_vendor(db, auth, "invoice.create")
    po = db.get(PurchaseOrder, po_id)
    if not po or po.vendor_id != vendor.id:
        raise NotFoundError("Order not found")
    if po.status not in {PurchaseOrderStatus.ACKNOWLEDGED, PurchaseOrderStatus.COMPLETED}:
        raise ConflictError("Acknowledge the purchase order before raising an invoice", code="ORDER_NOT_ACKNOWLEDGED")
    if po.status == PurchaseOrderStatus.CANCELLED:
        raise ConflictError("This order is cancelled", code="ORDER_CLOSED")
    existing = (
        db.execute(select(Invoice).where(Invoice.purchase_order_id == po.id, Invoice.status != InvoiceStatus.CANCELLED))
        .scalars()
        .first()
    )
    if existing:
        raise ConflictError("An invoice already exists for this purchase order", code="INVOICE_ALREADY_EXISTS")
    if data.due_date is not None and data.due_date < utcnow().date():
        raise ValidationError("Invoice due date cannot be in the past")
    invoice = Invoice(
        invoice_number=_unique_ref(db, Invoice, Invoice.invoice_number, "INV"),
        purchase_order_id=po.id,
        organisation_id=po.organisation_id,
        vendor_id=vendor.id,
        currency=po.currency,
        subtotal=po.subtotal,
        tax_rate=po.tax_rate,
        tax_amount=po.tax_amount,
        total_amount=po.total_amount,
        status=InvoiceStatus.ISSUED,
        due_date=data.due_date or (utcnow().date() + timedelta(days=15)),
        notes=(data.notes or "").strip() or None,
        created_by=auth.user.id,
    )
    db.add(invoice)
    db.flush()
    log_audit(
        db,
        action="invoice.created",
        entity_type="invoice",
        entity_id=invoice.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=po.organisation_id,
        vendor_id=vendor.id,
        meta={"invoice_number": invoice.invoice_number, "total_amount": str(invoice.total_amount)},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    notify_org_admins(
        db,
        po.organisation_id,
        type=NotificationType.INVOICE,
        title="Invoice received",
        body=f"{vendor.display_name} raised invoice {invoice.invoice_number} for {po.po_number}.",
        link=f"/orders/{po.id}",
        entity_type="invoice",
        entity_id=invoice.id,
    )
    db.commit()
    db.refresh(invoice)
    return invoice


def record_payment(db: Session, auth: AuthContext, invoice_id: uuid.UUID, data: PaymentRecordIn) -> Payment:
    org, member = require_org(db, auth, "payment.record")
    if member.role != OrgMemberRole.ORG_ADMIN:
        raise ForbiddenError("Only an organisation administrator can record payments")
    invoice = db.get(Invoice, invoice_id)
    if not invoice or invoice.organisation_id != org.id:
        raise NotFoundError("Invoice not found")
    if invoice.status not in {InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID}:
        raise ConflictError("This invoice is not awaiting payment", code="INVOICE_NOT_PAYABLE")
    amount = to_money(data.amount, field="amount")
    if amount <= 0:
        raise ValidationError("Payment amount must be greater than zero")
    payments = list(db.execute(select(Payment).where(Payment.invoice_id == invoice.id)).scalars())
    outstanding = Decimal(str(invoice.total_amount)) - sum(
        (Decimal(str(p.amount)) for p in payments if p.status in {PaymentStatus.RECORDED, PaymentStatus.CONFIRMED}),
        Decimal("0"),
    )
    if amount > outstanding:
        raise ValidationError(
            f"Payment exceeds the outstanding balance of {invoice.currency} {outstanding:,.2f}",
            code="PAYMENT_EXCEEDS_BALANCE",
            details={"outstanding": str(outstanding)},
        )
    payment = Payment(
        invoice_id=invoice.id,
        organisation_id=org.id,
        amount=amount,
        currency=invoice.currency,
        status=PaymentStatus.RECORDED,
        method=data.method,
        reference=data.reference.strip(),
        notes=(data.notes or "").strip() or None,
        recorded_by=auth.user.id,
        recorded_at=utcnow(),
    )
    db.add(payment)
    db.flush()
    _recompute_invoice_status(db, invoice)
    log_audit(
        db,
        action="payment.recorded",
        entity_type="payment",
        entity_id=payment.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        vendor_id=invoice.vendor_id,
        meta={
            "invoice_id": str(invoice.id),
            "amount": str(amount),
            "method": data.method,
            "reference": payment.reference,
        },
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    notify_vendor_members(
        db,
        invoice.vendor_id,
        type=NotificationType.PAYMENT,
        title="Payment recorded — confirmation needed",
        body=f"{org.name} recorded a payment of {invoice.currency} {amount:,.2f} against invoice {invoice.invoice_number}. Please confirm receipt.",
        link=f"/vendor/orders/{invoice.purchase_order_id}",
        entity_type="payment",
        entity_id=payment.id,
    )
    db.commit()
    db.refresh(payment)
    return payment


def confirm_payment(db: Session, auth: AuthContext, payment_id: uuid.UUID) -> Payment:
    vendor, _member = require_vendor(db, auth, "payment.confirm")
    payment = db.get(Payment, payment_id)
    if not payment:
        raise NotFoundError("Payment not found")
    invoice = db.get(Invoice, payment.invoice_id)
    if not invoice or invoice.vendor_id != vendor.id:
        raise NotFoundError("Payment not found")
    if payment.status != PaymentStatus.RECORDED:
        raise ConflictError("This payment has already been processed", code="PAYMENT_NOT_PENDING")
    payment.status = PaymentStatus.CONFIRMED
    payment.confirmed_by = auth.user.id
    payment.confirmed_at = utcnow()
    _recompute_invoice_status(db, invoice)
    log_audit(
        db,
        action="payment.confirmed",
        entity_type="payment",
        entity_id=payment.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=payment.organisation_id,
        vendor_id=vendor.id,
        meta={"invoice_id": str(invoice.id), "amount": str(payment.amount), "invoice_status": invoice.status.value},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    notify_org_admins(
        db,
        payment.organisation_id,
        type=NotificationType.PAYMENT,
        title="Payment confirmed by vendor",
        body=f"{vendor.display_name} confirmed receipt of {payment.currency} {Decimal(str(payment.amount)):,.2f} against invoice {invoice.invoice_number}.",
        link=f"/orders/{invoice.purchase_order_id}",
        entity_type="payment",
        entity_id=payment.id,
        exclude_user_id=auth.user.id,
    )
    db.commit()
    db.refresh(payment)
    return payment


# --------------------------------------------------------------------------- reviews
def create_review(db: Session, auth: AuthContext, po_id: uuid.UUID, data: ReviewCreateIn) -> Review:
    po, _side, _member = get_order_for_party(db, auth, po_id, write=True)
    if po.status != PurchaseOrderStatus.COMPLETED:
        raise ConflictError("You can review the vendor once the order is completed", code="REVIEW_NOT_ALLOWED")
    existing = db.execute(select(Review).where(Review.purchase_order_id == po.id)).scalar_one_or_none()
    if existing:
        raise ConflictError("A review already exists for this order", code="REVIEW_EXISTS")
    review = Review(
        purchase_order_id=po.id,
        request_id=po.request_id,
        organisation_id=po.organisation_id,
        vendor_id=po.vendor_id,
        reviewer_user_id=auth.user.id,
        rating=data.rating,
        title=data.title.strip(),
        comment=data.comment.strip(),
    )
    db.add(review)
    db.flush()
    log_audit(
        db,
        action="review.created",
        entity_type="review",
        entity_id=review.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=po.organisation_id,
        vendor_id=po.vendor_id,
        meta={"purchase_order_id": str(po.id), "rating": review.rating},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    notify_vendor_members(
        db,
        po.vendor_id,
        type=NotificationType.SYSTEM,
        title="New verified review",
        body=f"{po.po_number} was reviewed with {review.rating}/5 stars.",
        link=f"/vendor/orders/{po.id}",
        entity_type="review",
        entity_id=review.id,
    )
    db.commit()
    db.refresh(review)
    return review


# --------------------------------------------------------------------------- disputes
def create_dispute(db: Session, auth: AuthContext, data: DisputeCreateIn) -> Dispute:
    po = db.get(PurchaseOrder, data.purchase_order_id)
    if not po:
        raise NotFoundError("Purchase order not found")
    side: str
    if auth.user.account_type.value == "buyer":
        org, member = require_org(db, auth, "dispute.create")
        if org.id != po.organisation_id:
            raise NotFoundError("Purchase order not found")
        side = "buyer"
    elif auth.user.account_type.value == "vendor":
        vendor, _member = require_vendor(db, auth, "dispute.create")
        if vendor.id != po.vendor_id:
            raise NotFoundError("Purchase order not found")
        side = "vendor"
    else:
        raise NotFoundError("Purchase order not found")
    if po.status == PurchaseOrderStatus.CANCELLED:
        raise ConflictError("This order is cancelled", code="ORDER_CLOSED")
    active = (
        db.execute(
            select(Dispute).where(
                Dispute.purchase_order_id == po.id,
                Dispute.status.in_([DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW]),
            )
        )
        .scalars()
        .first()
    )
    if active:
        raise ConflictError("An active dispute already exists for this order", code="DISPUTE_ALREADY_OPEN")
    dispute = Dispute(
        reference=_unique_ref(db, Dispute, Dispute.reference, "DISP"),
        request_id=po.request_id,
        purchase_order_id=po.id,
        organisation_id=po.organisation_id,
        vendor_id=po.vendor_id,
        raised_by_user_id=auth.user.id,
        raised_by_party=side,
        category=data.category,
        title=data.title.strip(),
        description=data.description.strip(),
        status=DisputeStatus.OPEN,
    )
    db.add(dispute)
    db.flush()
    log_audit(
        db,
        action="dispute.created",
        entity_type="dispute",
        entity_id=dispute.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=po.organisation_id,
        vendor_id=po.vendor_id,
        meta={
            "reference": dispute.reference,
            "category": dispute.category,
            "raised_by": side,
            "po_number": po.po_number,
        },
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    if side == "buyer":
        notify_vendor_members(
            db,
            po.vendor_id,
            type=NotificationType.DISPUTE,
            title="Buyer raised a dispute",
            body=f"Dispute {dispute.reference} ({dispute.title}) was raised on {po.po_number}.",
            link=f"/vendor/orders/{po.id}",
            entity_type="dispute",
            entity_id=dispute.id,
        )
    else:
        vendor = db.get(Vendor, po.vendor_id)
        notify_org_admins(
            db,
            po.organisation_id,
            type=NotificationType.DISPUTE,
            title="Vendor raised a dispute",
            body=f"{vendor.display_name if vendor else 'Vendor'} raised dispute {dispute.reference} ({dispute.title}) on {po.po_number}.",
            link=f"/orders/{po.id}",
            entity_type="dispute",
            entity_id=dispute.id,
            exclude_user_id=auth.user.id,
        )
    db.commit()
    db.refresh(dispute)
    return dispute


def withdraw_dispute(db: Session, auth: AuthContext, dispute_id: uuid.UUID) -> Dispute:
    dispute = db.get(Dispute, dispute_id)
    if not dispute:
        raise NotFoundError("Dispute not found")
    side: str | None = None
    if auth.user.account_type.value == "buyer":
        found = get_org_for_user(db, auth.user.id)
        if found and found[0].id == dispute.organisation_id:
            from app.services.access import ORG_PERMISSIONS

            if "dispute.withdraw" in ORG_PERMISSIONS[found[1].role]:
                side = "buyer"
    elif auth.user.account_type.value == "vendor":
        if _vendor_admin_member(db, dispute.vendor_id, auth.user.id):
            side = "vendor"
    if not side or side != dispute.raised_by_party:
        raise NotFoundError("Dispute not found")
    if dispute.status not in {DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW}:
        raise ConflictError("This dispute can no longer be withdrawn", code="DISPUTE_NOT_WITHDRAWABLE")
    dispute.status = DisputeStatus.WITHDRAWN
    log_audit(
        db,
        action="dispute.withdrawn",
        entity_type="dispute",
        entity_id=dispute.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=dispute.organisation_id,
        vendor_id=dispute.vendor_id,
        meta={"reference": dispute.reference},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(dispute)
    return dispute


def get_dispute_for_party(db: Session, auth: AuthContext, dispute_id: uuid.UUID) -> Dispute:
    dispute = db.get(Dispute, dispute_id)
    if not dispute:
        raise NotFoundError("Dispute not found")
    if auth.user.account_type.value == "buyer":
        found = get_org_for_user(db, auth.user.id)
        if found and found[0].id == dispute.organisation_id:
            return dispute
    elif auth.user.account_type.value == "vendor":
        if _vendor_admin_member(db, dispute.vendor_id, auth.user.id):
            return dispute
    raise NotFoundError("Dispute not found")
