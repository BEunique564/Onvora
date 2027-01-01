"""Private document metadata and binary storage.

MVP trade-off: encrypted-at-rest object storage is simulated by storing validated
file bytes in PostgreSQL (`document_blobs`), with tenant-scoped authorisation and
short-lived HMAC-signed download links. The service layer is storage-agnostic, so an
S3/R2/GCS backend can replace `DocumentBlob` without touching callers.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, LargeBinary, String, Uuid, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, UUIDPrimaryKey, enum_col
from app.models.enums import DocumentKind, MalwareScanStatus


class Document(UUIDPrimaryKey, Base):
    __tablename__ = "documents"

    kind: Mapped[DocumentKind] = mapped_column(enum_col(DocumentKind, "document_kind"), nullable=False)
    uploaded_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    organisation_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("organisations.id", ondelete="CASCADE"), index=True
    )
    vendor_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("vendors.id", ondelete="CASCADE"), index=True)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    content_type: Mapped[str] = mapped_column(String(120), nullable=False)
    extension: Mapped[str] = mapped_column(String(12), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    malware_scan_status: Mapped[MalwareScanStatus] = mapped_column(
        enum_col(MalwareScanStatus, "malware_scan_status"), nullable=False, default=MalwareScanStatus.CLEAN
    )
    link_nonce: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())


class DocumentBlob(Base):
    __tablename__ = "document_blobs"

    document_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("documents.id", ondelete="CASCADE"), primary_key=True
    )
    data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
