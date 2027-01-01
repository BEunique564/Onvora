"""Platform administration routes (scoped by admin role)."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Query

from app.api.deps import CurrentAuth, DbSession
from app.models.core import User
from app.models.files import Document
from app.schemas.procurement import (
    AdminUserStatusIn,
    DisputeResolveIn,
    MatchingWeightsIn,
    VerificationReviewIn,
)
from app.services import admin as admin_service
from app.services import files as file_service
from app.services.access import require_admin
from app.services.serializers import dispute_dict, user_dict, verification_dict

router = APIRouter(prefix="/admin", tags=["admin"])


@router.get("/overview")
def overview(auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    require_admin(auth, "admin.monitor")
    return admin_service.admin_overview(db)


@router.get("/verifications")
def list_verifications(
    auth: CurrentAuth,
    db: DbSession,
    status: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
) -> dict[str, Any]:
    require_admin(auth, "admin.verifications")
    items, total, page, page_size = admin_service.list_verifications(
        db, status_filter=status, page=page, page_size=page_size
    )
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.get("/verifications/{verification_id}/document")
def verification_document(verification_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    require_admin(auth, "admin.verifications")
    record = db.get(admin_service.VendorVerification, verification_id)
    if not record:
        from app.core.errors import NotFoundError

        raise NotFoundError("Verification submission not found")
    doc = db.get(Document, record.document_id)
    if not doc:
        from app.core.errors import NotFoundError

        raise NotFoundError("Document not found")
    link = file_service.create_download_link(doc)
    return {
        "document_id": str(doc.id),
        "filename": doc.filename,
        "content_type": doc.content_type,
        "size_bytes": doc.size_bytes,
        "sha256": doc.sha256,
        **link,
    }


@router.post("/verifications/{verification_id}/review")
def review_verification(
    verification_id: uuid.UUID, data: VerificationReviewIn, auth: CurrentAuth, db: DbSession
) -> dict[str, Any]:
    record = admin_service.review_verification(db, auth, verification_id, data)
    payload = verification_dict(record)
    vendor = db.get(admin_service.Vendor, record.vendor_id)
    if vendor:
        payload["vendor"] = {
            "id": str(vendor.id),
            "display_name": vendor.display_name,
            "legal_name": vendor.legal_name,
            "verification_status": vendor.verification_status.value,
            "gstin": vendor.gstin,
        }
    return payload


@router.get("/users")
def list_users(
    auth: CurrentAuth,
    db: DbSession,
    q: str | None = Query(default=None, max_length=120),
    account_type: str | None = Query(default=None, pattern="^(buyer|vendor|admin)$"),
    is_active: bool | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
) -> dict[str, Any]:
    require_admin(auth, "admin.users")
    items, total, page, page_size = admin_service.list_users(
        db, q=q, account_type=account_type, is_active=is_active, page=page, page_size=page_size
    )
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.patch("/users/{user_id}/status")
def set_user_status(user_id: uuid.UUID, data: AdminUserStatusIn, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    user = admin_service.set_user_status(db, auth, user_id, is_active=data.is_active)
    return user_dict(user)


@router.get("/audit")
def list_audit(
    auth: CurrentAuth,
    db: DbSession,
    action: str | None = Query(default=None, max_length=80),
    actor_user_id: uuid.UUID | None = None,
    entity_type: str | None = Query(default=None, max_length=48),
    organisation_id: uuid.UUID | None = None,
    date_from: str | None = Query(default=None, max_length=32),
    date_to: str | None = Query(default=None, max_length=32),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
) -> dict[str, Any]:
    require_admin(auth, "admin.audit")
    items, total, page, page_size = admin_service.list_audit_events(
        db,
        action=action,
        actor_user_id=actor_user_id,
        entity_type=entity_type,
        organisation_id=organisation_id,
        date_from=date_from,
        date_to=date_to,
        page=page,
        page_size=page_size,
    )
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.get("/audit/integrity")
def audit_integrity(auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    require_admin(auth, "admin.audit")
    return admin_service.audit_integrity(db)


@router.get("/finance")
def finance(
    auth: CurrentAuth,
    db: DbSession,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
) -> dict[str, Any]:
    require_admin(auth, "admin.finance")
    return admin_service.finance_overview(db, page=page, page_size=page_size)


@router.get("/disputes")
def list_disputes(
    auth: CurrentAuth,
    db: DbSession,
    status: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
) -> dict[str, Any]:
    require_admin(auth, "admin.disputes")
    rows, total, page, page_size = admin_service.list_admin_disputes(
        db, status_filter=status, page=page, page_size=page_size
    )
    items = []
    for dispute in rows:
        payload = dispute_dict(db, dispute)
        raiser = db.get(User, dispute.raised_by_user_id) if dispute.raised_by_user_id else None
        payload["raised_by"] = (
            {"id": str(raiser.id), "full_name": raiser.full_name, "email": raiser.email} if raiser else None
        )
        items.append(payload)
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.post("/disputes/{dispute_id}/resolve")
def resolve_dispute(dispute_id: uuid.UUID, data: DisputeResolveIn, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    dispute = admin_service.resolve_dispute(db, auth, dispute_id, data)
    return dispute_dict(db, dispute)


@router.get("/matching-weights")
def get_matching_weights(auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    require_admin(auth, "admin.matching", "admin.monitor")
    return admin_service.get_matching_weights(db)


@router.put("/matching-weights")
def set_matching_weights(data: MatchingWeightsIn, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    return admin_service.set_matching_weights(db, auth, data)
