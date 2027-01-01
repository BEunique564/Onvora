"""Procurement requests, specifications, invitations and matching snapshots."""

from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utcnow
from app.models.base import Base, Timestamps, UUIDPrimaryKey, enum_col
from app.models.enums import (
    BiddingMode,
    BudgetVisibility,
    InvitationStatusForVendor,
    ProcurementKind,
    RequestStatus,
    RequestType,
    RequestVisibility,
    SpecSource,
    Urgency,
)


class ProcurementRequest(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "procurement_requests"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="quantity_positive"),
        CheckConstraint(
            "budget_min IS NULL OR budget_max IS NULL OR budget_min <= budget_max", name="budget_range_valid"
        ),
        CheckConstraint("budget_min IS NULL OR budget_min >= 0", name="budget_min_non_negative"),
        CheckConstraint("budget_max IS NULL OR budget_max >= 0", name="budget_max_non_negative"),
        Index("ix_requests_org_status", "organisation_id", "status"),
        Index("ix_requests_discovery", "status", "visibility", "category_id"),
        Index("ix_requests_deadline", "quotation_deadline"),
    )

    reference_code: Mapped[str] = mapped_column(String(24), nullable=False, unique=True, index=True)
    organisation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    request_type: Mapped[RequestType] = mapped_column(
        enum_col(RequestType, "request_type"), nullable=False, default=RequestType.RFQ
    )
    procurement_kind: Mapped[ProcurementKind] = mapped_column(
        enum_col(ProcurementKind, "procurement_kind"), nullable=False, default=ProcurementKind.PRODUCT
    )
    category_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("categories.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    description: Mapped[str] = mapped_column(Text, nullable=False)
    original_brief: Mapped[str | None] = mapped_column(Text)
    ai_interpretation: Mapped[dict | None] = mapped_column(JSONB)
    ai_assisted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    ai_session_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("ai_agent_sessions.id", ondelete="SET NULL")
    )
    quantity: Mapped[float] = mapped_column(Numeric(14, 3), nullable=False)
    unit: Mapped[str] = mapped_column(String(40), nullable=False)
    technical_specifications: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    quality_standards: Mapped[str | None] = mapped_column(Text)
    budget_min: Mapped[float | None] = mapped_column(Numeric(14, 2))
    budget_max: Mapped[float | None] = mapped_column(Numeric(14, 2))
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="INR", server_default="INR")
    budget_visibility: Mapped[BudgetVisibility] = mapped_column(
        enum_col(BudgetVisibility, "budget_visibility"), nullable=False, default=BudgetVisibility.HIDDEN
    )
    delivery_location_city: Mapped[str] = mapped_column(String(100), nullable=False)
    delivery_location_state: Mapped[str] = mapped_column(String(100), nullable=False)
    delivery_location_state_code: Mapped[str] = mapped_column(String(8), nullable=False)
    delivery_location_country: Mapped[str] = mapped_column(String(2), nullable=False, default="IN", server_default="IN")
    delivery_location_pincode: Mapped[str | None] = mapped_column(String(12))
    required_by_date: Mapped[date | None] = mapped_column(Date)
    delivery_days: Mapped[int | None] = mapped_column(Integer)
    warranty_required: Mapped[str | None] = mapped_column(Text)
    installation_required: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    installation_notes: Mapped[str | None] = mapped_column(Text)
    payment_terms: Mapped[str | None] = mapped_column(Text)
    quotation_deadline: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    visibility: Mapped[RequestVisibility] = mapped_column(
        enum_col(RequestVisibility, "request_visibility"), nullable=False, default=RequestVisibility.PUBLIC
    )
    bidding_mode: Mapped[BiddingMode] = mapped_column(
        enum_col(BiddingMode, "bidding_mode"), nullable=False, default=BiddingMode.SEALED
    )
    urgency: Mapped[Urgency] = mapped_column(enum_col(Urgency, "urgency"), nullable=False, default=Urgency.STANDARD)
    recurring: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    recurrence_rule: Mapped[str | None] = mapped_column(String(120))
    status: Mapped[RequestStatus] = mapped_column(
        enum_col(RequestStatus, "request_status"), nullable=False, default=RequestStatus.DRAFT
    )
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    awarded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancelled_reason: Mapped[str | None] = mapped_column(Text)
    awarded_quotation_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("quotations.id", ondelete="SET NULL", use_alter=True, name="fk_requests_awarded_quotation")
    )


class RequestSpecification(UUIDPrimaryKey, Base):
    __tablename__ = "request_specifications"
    __table_args__ = (Index("ix_request_specs_request_order", "request_id", "display_order"),)

    request_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("procurement_requests.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(140), nullable=False)
    value: Mapped[str | None] = mapped_column(Text)
    unit: Mapped[str | None] = mapped_column(String(32))
    is_required: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    source: Mapped[SpecSource] = mapped_column(
        enum_col(SpecSource, "spec_source"), nullable=False, default=SpecSource.BUYER
    )
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")


class RequestAttachment(UUIDPrimaryKey, Base):
    __tablename__ = "request_attachments"
    __table_args__ = (UniqueConstraint("request_id", "document_id", name="uq_request_attachments_request_document"),)

    request_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("procurement_requests.id", ondelete="CASCADE"), nullable=False, index=True
    )
    document_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("documents.id", ondelete="CASCADE"), nullable=False)
    uploaded_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )


class RequestInvitation(UUIDPrimaryKey, Base):
    __tablename__ = "request_invitations"
    __table_args__ = (
        UniqueConstraint("request_id", "vendor_id", name="uq_request_invitations_request_vendor"),
        Index("ix_request_invitations_vendor_status", "vendor_id", "status"),
    )

    request_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("procurement_requests.id", ondelete="CASCADE"), nullable=False, index=True
    )
    vendor_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False, index=True
    )
    invited_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    status: Mapped[InvitationStatusForVendor] = mapped_column(
        enum_col(InvitationStatusForVendor, "vendor_invitation_status"),
        nullable=False,
        default=InvitationStatusForVendor.INVITED,
    )
    message: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class VendorMatch(UUIDPrimaryKey, Base):
    __tablename__ = "vendor_matches"
    __table_args__ = (UniqueConstraint("request_id", "vendor_id", name="uq_vendor_matches_request_vendor"),)

    request_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("procurement_requests.id", ondelete="CASCADE"), nullable=False, index=True
    )
    vendor_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False, index=True
    )
    score: Mapped[float] = mapped_column(Numeric(5, 2), nullable=False)
    score_version: Mapped[str] = mapped_column(String(32), nullable=False)
    breakdown: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    matched_criteria: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    unknown_criteria: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    unsatisfied_criteria: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    data_completeness: Mapped[float] = mapped_column(Numeric(5, 2), nullable=False)
    computed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )
