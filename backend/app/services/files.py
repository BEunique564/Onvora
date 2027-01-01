"""Private document storage, upload validation, malware screening and signed links."""

from __future__ import annotations

import hashlib
import io
import os
import re
import uuid
import zipfile
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ForbiddenError, NotFoundError, PayloadTooLargeError, UnsupportedMediaError, ValidationError
from app.core.security import create_file_token
from app.models.enums import (
    AccountType,
    AdminScope,
    DocumentKind,
    MalwareScanStatus,
    MemberStatus,
    RequestStatus,
    RequestVisibility,
)
from app.models.files import Document, DocumentBlob
from app.models.quotation import Negotiation, NegotiationMessage, Quotation, QuotationAttachment
from app.models.request import ProcurementRequest, RequestAttachment, RequestInvitation
from app.models.vendor import VendorCategory, VendorMember
from app.services.access import AuthContext

EICAR_SIGNATURE = b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"

EXTENSION_CONTENT_TYPES = {
    "pdf": "application/pdf",
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}
ALLOWED_EXTENSIONS = set(EXTENSION_CONTENT_TYPES)
MAX_FILENAME_LENGTH = 180

# Which admin scopes may access which document kinds (least privilege).
ADMIN_DOCUMENT_SCOPES: dict[DocumentKind, set[AdminScope]] = {
    DocumentKind.VERIFICATION_DOCUMENT: {AdminScope.VERIFICATION, AdminScope.OWNER},
    DocumentKind.REQUEST_ATTACHMENT: {AdminScope.SUPPORT, AdminScope.OWNER},
    DocumentKind.QUOTATION_ATTACHMENT: {AdminScope.SUPPORT, AdminScope.OWNER},
    DocumentKind.MESSAGE_ATTACHMENT: {AdminScope.SUPPORT, AdminScope.OWNER},
    DocumentKind.CONTRACT_DOCUMENT: {AdminScope.FINANCE, AdminScope.OWNER},
    DocumentKind.INVOICE_DOCUMENT: {AdminScope.FINANCE, AdminScope.OWNER},
}


@dataclass
class ValidatedUpload:
    filename: str
    extension: str
    content_type: str
    data: bytes
    sha256: str


def _sniff_extension(data: bytes, ext: str) -> bool:
    if ext == "pdf":
        return data.startswith(b"%PDF-")
    if ext == "png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    if ext in {"jpg", "jpeg"}:
        return data.startswith(b"\xff\xd8\xff")
    if ext in {"docx", "xlsx"}:
        if not data.startswith(b"PK\x03\x04"):
            return False
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                names = set(archive.namelist())
                if "[Content_Types].xml" not in names:
                    return False
                if ext == "docx":
                    return "word/document.xml" in names
                return "xl/workbook.xml" in names
        except zipfile.BadZipFile:
            return False
    return False


def sanitize_filename(filename: str) -> str:
    base = os.path.basename((filename or "file").replace("\\", "/"))
    base = re.sub(r"[\x00-\x1f\x7f]", "", base).strip()
    base = re.sub(r"[^A-Za-z0-9 ._()\-]", "_", base)
    base = base.strip(" .") or "file"
    if len(base) > MAX_FILENAME_LENGTH:
        stem, dot, suffix = base.rpartition(".")
        if dot and len(suffix) <= 10:
            base = stem[: MAX_FILENAME_LENGTH - len(suffix) - 1] + "." + suffix
        else:
            base = base[:MAX_FILENAME_LENGTH]
    return base


def validate_upload(filename: str, data: bytes) -> ValidatedUpload:
    from app.core.config import get_settings

    settings = get_settings()
    if not data:
        raise ValidationError("The uploaded file is empty")
    if len(data) > settings.max_upload_bytes:
        limit_mb = settings.max_upload_bytes // (1024 * 1024)
        raise PayloadTooLargeError(f"File exceeds the {limit_mb} MB upload limit")

    clean_name = sanitize_filename(filename)
    ext = clean_name.rsplit(".", 1)[-1].lower() if "." in clean_name else ""
    if ext not in ALLOWED_EXTENSIONS:
        raise UnsupportedMediaError("Unsupported file type. Allowed formats: PDF, JPG, JPEG, PNG, DOCX, XLSX")
    if not _sniff_extension(data, ext):
        raise UnsupportedMediaError("File content does not match its extension")

    # Malware screening: built-in EICAR test-signature detection. A ClamAV or
    # object-storage virus-scan hook can be layered in front of store_document().
    if EICAR_SIGNATURE in data:
        raise ValidationError("The file failed malware screening and was not stored", code="FILE_INFECTED")
    return ValidatedUpload(
        filename=clean_name,
        extension="jpg" if ext == "jpeg" else ext,
        content_type=EXTENSION_CONTENT_TYPES[ext],
        data=data,
        sha256=hashlib.sha256(data).hexdigest(),
    )


def store_document(
    db: Session,
    *,
    upload: ValidatedUpload,
    kind: DocumentKind,
    uploaded_by: uuid.UUID | None,
    organisation_id: uuid.UUID | None = None,
    vendor_id: uuid.UUID | None = None,
) -> Document:
    doc = Document(
        kind=kind,
        uploaded_by=uploaded_by,
        organisation_id=organisation_id,
        vendor_id=vendor_id,
        filename=upload.filename,
        content_type=upload.content_type,
        extension=upload.extension,
        size_bytes=len(upload.data),
        sha256=upload.sha256,
        malware_scan_status=MalwareScanStatus.CLEAN,
    )
    db.add(doc)
    db.flush()
    db.add(DocumentBlob(document_id=doc.id, data=upload.data))
    db.flush()
    return doc


def create_download_link(document: Document, ttl_seconds: int | None = None) -> dict:
    token, expires_at = create_file_token(document.id, document.link_nonce, ttl_seconds)
    return {
        "url": f"/api/v1/files/{document.id}/download?token={token}",
        "expires_at": expires_at,
    }


def _vendor_can_view_request(db: Session, vendor_id: uuid.UUID, request: ProcurementRequest) -> bool:
    if request.status == RequestStatus.DRAFT:
        return False
    invitation = db.execute(
        select(RequestInvitation.id).where(
            RequestInvitation.request_id == request.id, RequestInvitation.vendor_id == vendor_id
        )
    ).first()
    if invitation:
        return True
    if request.visibility not in {RequestVisibility.PUBLIC, RequestVisibility.CATEGORY}:
        return False
    if request.status not in {RequestStatus.OPEN, RequestStatus.UNDER_REVIEW}:
        return False
    if request.visibility == RequestVisibility.CATEGORY:
        has_category = db.execute(
            select(VendorCategory.category_id).where(
                VendorCategory.vendor_id == vendor_id, VendorCategory.category_id == request.category_id
            )
        ).first()
        return has_category is not None
    return True


def _user_in_org(db: Session, user_id: uuid.UUID, organisation_id: uuid.UUID) -> bool:
    from app.models.core import OrganisationMember

    return (
        db.execute(
            select(OrganisationMember.id).where(
                OrganisationMember.user_id == user_id,
                OrganisationMember.organisation_id == organisation_id,
                OrganisationMember.status == MemberStatus.ACTIVE,
            )
        ).first()
        is not None
    )


def _vendor_ids_for_user(db: Session, user_id: uuid.UUID) -> set[uuid.UUID]:
    return set(db.execute(select(VendorMember.vendor_id).where(VendorMember.user_id == user_id)).scalars())


def can_access_document(db: Session, auth: AuthContext, doc: Document) -> bool:
    user = auth.user
    if user.account_type == AccountType.ADMIN:
        allowed_scopes = ADMIN_DOCUMENT_SCOPES.get(doc.kind, {AdminScope.OWNER})
        return user.admin_scope in allowed_scopes

    if doc.kind == DocumentKind.VERIFICATION_DOCUMENT:
        return doc.vendor_id is not None and doc.vendor_id in _vendor_ids_for_user(db, user.id)

    if doc.kind == DocumentKind.REQUEST_ATTACHMENT:
        link = db.execute(
            select(RequestAttachment, ProcurementRequest)
            .join(ProcurementRequest, ProcurementRequest.id == RequestAttachment.request_id)
            .where(RequestAttachment.document_id == doc.id)
        ).first()
        if not link:
            return False
        request = link[1]
        if _user_in_org(db, user.id, request.organisation_id):
            return True
        if user.account_type == AccountType.VENDOR:
            for vendor_id in _vendor_ids_for_user(db, user.id):
                if _vendor_can_view_request(db, vendor_id, request):
                    return True
        return False

    if doc.kind == DocumentKind.QUOTATION_ATTACHMENT:
        link = db.execute(
            select(QuotationAttachment, Quotation)
            .join(Quotation, Quotation.id == QuotationAttachment.quotation_id)
            .where(QuotationAttachment.document_id == doc.id)
        ).first()
        if not link:
            return False
        quote = link[1]
        request = db.get(ProcurementRequest, quote.request_id)
        if not request:
            return False
        if _user_in_org(db, user.id, request.organisation_id):
            return True
        return quote.vendor_id in _vendor_ids_for_user(db, user.id)

    if doc.kind == DocumentKind.MESSAGE_ATTACHMENT:
        message = db.execute(
            select(NegotiationMessage).where(NegotiationMessage.attachment_id == doc.id).limit(1)
        ).scalar_one_or_none()
        if not message:
            return False
        negotiation = db.get(Negotiation, message.negotiation_id)
        if not negotiation:
            return False
        if _user_in_org(db, user.id, negotiation.organisation_id):
            return True
        return negotiation.vendor_id in _vendor_ids_for_user(db, user.id)

    # Contract / invoice documents (future file exports) are accessible to parties.
    if doc.organisation_id and _user_in_org(db, user.id, doc.organisation_id):
        return True
    if doc.vendor_id and doc.vendor_id in _vendor_ids_for_user(db, user.id):
        return True
    return False


def authorize_document(db: Session, auth: AuthContext, document_id: uuid.UUID) -> Document:
    doc = db.get(Document, document_id)
    if not doc:
        raise NotFoundError("Document not found")
    if not can_access_document(db, auth, doc):
        # 404 rather than 403 avoids confirming that a document exists.
        raise NotFoundError("Document not found")
    return doc


def forbid_document() -> ForbiddenError:
    return ForbiddenError("You do not have access to this document")
