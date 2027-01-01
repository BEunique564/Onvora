"""Vendor organisations, catalogue, serviceability and verification models."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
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
    CatalogueKind,
    VendorBusinessType,
    VerificationDocType,
    VerificationStatus,
)


class Vendor(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "vendors"
    __table_args__ = (
        UniqueConstraint("gstin", name="uq_vendors_gstin"),
        CheckConstraint("years_experience >= 0 AND years_experience <= 150", name="years_experience_range"),
        Index("ix_vendors_verification_active", "verification_status", "is_active"),
        Index("ix_vendors_state_city", "state_code", "city"),
    )

    owner_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    legal_name: Mapped[str] = mapped_column(String(220), nullable=False)
    display_name: Mapped[str] = mapped_column(String(180), nullable=False)
    business_type: Mapped[VendorBusinessType] = mapped_column(
        enum_col(VendorBusinessType, "vendor_business_type"), nullable=False
    )
    gstin: Mapped[str | None] = mapped_column(String(15))
    pan_encrypted: Mapped[str | None] = mapped_column(Text)
    description: Mapped[str | None] = mapped_column(Text)
    years_experience: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    address_line1: Mapped[str] = mapped_column(String(220), nullable=False)
    address_line2: Mapped[str | None] = mapped_column(String(220))
    city: Mapped[str] = mapped_column(String(100), nullable=False)
    district: Mapped[str | None] = mapped_column(String(100))
    state: Mapped[str] = mapped_column(String(100), nullable=False)
    state_code: Mapped[str] = mapped_column(String(8), nullable=False)
    pincode: Mapped[str] = mapped_column(String(12), nullable=False)
    country: Mapped[str] = mapped_column(String(2), nullable=False, default="IN", server_default="IN")
    contact_name: Mapped[str] = mapped_column(String(120), nullable=False)
    contact_email: Mapped[str] = mapped_column(String(320), nullable=False)
    contact_phone: Mapped[str] = mapped_column(String(24), nullable=False)
    website: Mapped[str | None] = mapped_column(String(255))
    delivery_capabilities: Mapped[str | None] = mapped_column(Text)
    installation_capabilities: Mapped[str | None] = mapped_column(Text)
    warranty_support: Mapped[str | None] = mapped_column(Text)
    pricing_note: Mapped[str | None] = mapped_column(Text)
    verification_status: Mapped[VerificationStatus] = mapped_column(
        enum_col(VerificationStatus, "verification_status"),
        nullable=False,
        default=VerificationStatus.NOT_SUBMITTED,
        server_default=VerificationStatus.NOT_SUBMITTED.value,
    )
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    verification_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    onboarding_completed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")


class VendorMember(UUIDPrimaryKey, Base):
    __tablename__ = "vendor_members"
    __table_args__ = (UniqueConstraint("vendor_id", "user_id", name="uq_vendor_members_vendor_user"),)

    vendor_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    role: Mapped[str] = mapped_column(String(24), nullable=False, default="vendor_admin")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )


class VendorCategory(Base):
    __tablename__ = "vendor_categories"

    vendor_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("vendors.id", ondelete="CASCADE"), primary_key=True)
    category_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("categories.id", ondelete="RESTRICT"), primary_key=True, index=True
    )
    is_primary: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")


class VendorServiceLocation(UUIDPrimaryKey, Base):
    __tablename__ = "vendor_service_locations"
    __table_args__ = (
        UniqueConstraint("vendor_id", "state_code", "city", name="uq_vendor_service_location"),
        Index("ix_vendor_locations_state_city", "state_code", "city"),
    )

    vendor_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False, index=True
    )
    country: Mapped[str] = mapped_column(String(2), nullable=False, default="IN", server_default="IN")
    state: Mapped[str] = mapped_column(String(100), nullable=False)
    state_code: Mapped[str] = mapped_column(String(8), nullable=False)
    city: Mapped[str | None] = mapped_column(String(100))


class VendorVerification(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "vendor_verifications"
    __table_args__ = (Index("ix_vendor_verifications_vendor_created", "vendor_id", "created_at"),)

    vendor_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False, index=True
    )
    submitted_by: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    document_type: Mapped[VerificationDocType] = mapped_column(
        enum_col(VerificationDocType, "verification_doc_type"), nullable=False
    )
    document_number_masked: Mapped[str | None] = mapped_column(String(32))
    notes: Mapped[str | None] = mapped_column(Text)
    document_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("documents.id", ondelete="RESTRICT"), nullable=False
    )
    status: Mapped[VerificationStatus] = mapped_column(
        enum_col(VerificationStatus, "verification_record_status"),
        nullable=False,
        default=VerificationStatus.PENDING,
    )
    reviewer_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    outcome_reason: Mapped[str | None] = mapped_column(Text)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CatalogueItem(UUIDPrimaryKey, Timestamps, Base):
    __tablename__ = "catalogue_items"
    __table_args__ = (
        Index("ix_catalogue_items_vendor_kind", "vendor_id", "kind"),
        CheckConstraint("indicative_price IS NULL OR indicative_price >= 0", name="indicative_price_non_negative"),
    )

    vendor_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False, index=True
    )
    kind: Mapped[CatalogueKind] = mapped_column(enum_col(CatalogueKind, "catalogue_kind"), nullable=False)
    category_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("categories.id", ondelete="RESTRICT"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    unit: Mapped[str | None] = mapped_column(String(32))
    indicative_price: Mapped[float | None] = mapped_column(Numeric(14, 2))
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="INR", server_default="INR")
    specifications: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")


class SavedVendor(UUIDPrimaryKey, Base):
    __tablename__ = "saved_vendors"
    __table_args__ = (UniqueConstraint("organisation_id", "vendor_id", name="uq_saved_vendors_org_vendor"),)

    organisation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    vendor_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False, index=True
    )
    saved_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, server_default=func.now()
    )
