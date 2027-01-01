"""Quotations, immutable versions, negotiations and counter-offers."""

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
    CounterOfferStatus,
    NegotiationMessageKind,
    QuotationStatus,
)


class Quotation(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "quotations"
    __table_args__ = (
        UniqueConstraint("request_id", "vendor_id", name="uq_quotations_request_vendor"),
        CheckConstraint("delivery_days >= 1", name="delivery_days_positive"),
        CheckConstraint("subtotal >= 0 AND total_amount >= 0", name="amounts_non_negative"),
        Index("ix_quotations_vendor_status", "vendor_id", "status"),
        Index("ix_quotations_request_status", "request_id", "status"),
    )

    request_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("procurement_requests.id", ondelete="CASCADE"), nullable=False
    )
    vendor_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    status: Mapped[QuotationStatus] = mapped_column(
        enum_col(QuotationStatus, "quotation_status"), nullable=False, default=QuotationStatus.SUBMITTED
    )
    version_number: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="INR", server_default="INR")

    items_subtotal: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False)
    negotiated_adjustment: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False, default=0, server_default="0")
    subtotal: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False)
    tax_rate: Mapped[float] = mapped_column(Numeric(5, 2), nullable=False, default=0, server_default="0")
    tax_amount: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False, default=0, server_default="0")
    transport_amount: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False, default=0, server_default="0")
    installation_amount: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False, default=0, server_default="0")
    other_charges_amount: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False, default=0, server_default="0")
    other_charges_description: Mapped[str | None] = mapped_column(String(240))
    total_amount: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False)

    delivery_days: Mapped[int] = mapped_column(Integer, nullable=False)
    warranty_months: Mapped[int | None] = mapped_column(Integer)
    warranty_terms: Mapped[str | None] = mapped_column(Text)
    payment_terms: Mapped[str | None] = mapped_column(Text)
    validity_until: Mapped[date] = mapped_column(Date, nullable=False)
    technical_proposal: Mapped[str | None] = mapped_column(Text)
    exclusions: Mapped[str | None] = mapped_column(Text)
    assumptions: Mapped[str | None] = mapped_column(Text)
    additional_conditions: Mapped[str | None] = mapped_column(Text)
    # [{"specification": name, "status": complies|partial|does_not_comply|not_applicable, "note": str}]
    spec_compliance: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)

    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    revised_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    withdrawal_reason: Mapped[str | None] = mapped_column(Text)


class QuotationItem(UUIDPrimaryKey, Base):
    __tablename__ = "quotation_items"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="quotation_item_quantity_positive"),
        CheckConstraint("unit_price >= 0 AND amount >= 0", name="quotation_item_amounts_non_negative"),
        Index("ix_quotation_items_quotation_order", "quotation_id", "display_order"),
    )

    quotation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("quotations.id", ondelete="CASCADE"), nullable=False
    )
    description: Mapped[str] = mapped_column(String(300), nullable=False)
    unit: Mapped[str] = mapped_column(String(32), nullable=False, default="unit")
    quantity: Mapped[float] = mapped_column(Numeric(14, 3), nullable=False)
    unit_price: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False)
    amount: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")


class QuotationVersion(UUIDPrimaryKey, Base):
    """Immutable snapshot written on every submission or revision."""

    __tablename__ = "quotation_versions"
    __table_args__ = (
        UniqueConstraint("quotation_id", "version_number", name="uq_quotation_versions_quotation_version"),
        Index("ix_quotation_versions_request", "request_id"),
    )

    quotation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("quotations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    request_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("procurement_requests.id", ondelete="CASCADE"), nullable=False
    )
    vendor_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False)
    total_amount: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False)
    change_summary: Mapped[str | None] = mapped_column(String(400))
    created_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )


class QuotationAttachment(UUIDPrimaryKey, Base):
    __tablename__ = "quotation_attachments"
    __table_args__ = (UniqueConstraint("quotation_id", "document_id", name="uq_quotation_attachments_quote_document"),)

    quotation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("quotations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    document_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("documents.id", ondelete="CASCADE"), nullable=False)
    uploaded_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )


class Negotiation(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "negotiations"

    quotation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("quotations.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    request_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("procurement_requests.id", ondelete="CASCADE"), nullable=False, index=True
    )
    organisation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    vendor_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False, index=True
    )
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="open", server_default="open")


class CounterOffer(UUIDPrimaryKey, Base):
    __tablename__ = "counter_offers"
    __table_args__ = (
        CheckConstraint("proposed_subtotal >= 0", name="counter_offer_subtotal_non_negative"),
        CheckConstraint("delivery_days >= 1", name="counter_offer_delivery_days_positive"),
        Index("ix_counter_offers_quotation_status", "quotation_id", "status"),
    )

    quotation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("quotations.id", ondelete="CASCADE"), nullable=False
    )
    negotiation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("negotiations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    proposed_by_party: Mapped[str] = mapped_column(String(16), nullable=False)  # buyer | vendor
    proposed_by_user: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    proposed_subtotal: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False)
    proposed_total_amount: Mapped[float] = mapped_column(Numeric(14, 2), nullable=False)
    delivery_days: Mapped[int] = mapped_column(Integer, nullable=False)
    warranty_months: Mapped[int | None] = mapped_column(Integer)
    payment_terms: Mapped[str | None] = mapped_column(Text)
    message: Mapped[str | None] = mapped_column(Text)
    status: Mapped[CounterOfferStatus] = mapped_column(
        enum_col(CounterOfferStatus, "counter_offer_status"), nullable=False, default=CounterOfferStatus.PENDING
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    responded_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))


class NegotiationMessage(UUIDPrimaryKey, Base):
    __tablename__ = "negotiation_messages"
    __table_args__ = (Index("ix_negotiation_messages_thread_created", "negotiation_id", "created_at"),)

    negotiation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("negotiations.id", ondelete="CASCADE"), nullable=False
    )
    sender_user_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    sender_party: Mapped[str] = mapped_column(String(16), nullable=False)  # buyer | vendor | system
    kind: Mapped[NegotiationMessageKind] = mapped_column(
        enum_col(NegotiationMessageKind, "negotiation_message_kind"), nullable=False
    )
    body: Mapped[str] = mapped_column(Text, nullable=False)
    counter_offer_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid,
        ForeignKey(
            "counter_offers.id", ondelete="SET NULL", use_alter=True, name="fk_negotiation_messages_counter_offer"
        ),
    )
    is_ai_drafted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    attachment_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("documents.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )
