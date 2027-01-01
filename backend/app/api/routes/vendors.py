"""Vendor directory, onboarding, catalogue, verification and saved vendors."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, File, Form, Query, UploadFile
from sqlalchemy import case, func, or_, select, update
from sqlalchemy.orm import Session

from app.api.deps import CurrentAuth, DbSession, OptionalAuth
from app.core.clock import utcnow
from app.core.errors import ConflictError, NotFoundError
from app.core.security import encrypt_sensitive  # noqa: F401  (kept for symmetry with services)
from app.models.core import Category
from app.models.enums import VerificationStatus
from app.models.vendor import (
    CatalogueItem,
    SavedVendor,
    Vendor,
    VendorCategory,
    VendorServiceLocation,
    VendorVerification,
)
from app.schemas.core import CatalogueItemIn, CatalogueItemUpdate, VendorCreate, VendorUpdate
from app.services import accounts
from app.services.access import require_org, require_vendor, require_vendor_admin
from app.services.audit import log_audit
from app.services.files import validate_upload
from app.services.serializers import (
    catalogue_item_dict,
    iso,
    vendor_me_dict,
    vendor_public_dict,
    verification_dict,
)

router = APIRouter(prefix="/vendors", tags=["vendors"])


def _expire_stale_verifications(db: Session) -> None:
    now = utcnow()
    db.execute(
        update(Vendor)
        .where(
            Vendor.verification_status == VerificationStatus.VERIFIED,
            Vendor.verification_expires_at.is_not(None),
            Vendor.verification_expires_at <= now,
        )
        .values(verification_status=VerificationStatus.EXPIRED)
    )
    db.commit()


# --------------------------------------------------------------------------- directory (public / optional auth)
@router.get("")
def list_vendors(
    db: DbSession,
    auth: OptionalAuth,
    q: str | None = Query(default=None, max_length=120),
    category_id: uuid.UUID | None = None,
    state: str | None = Query(default=None, max_length=8),
    city: str | None = Query(default=None, max_length=100),
    verified_only: bool = False,
    sort: str = Query(default="recommended", pattern="^(recommended|name|experience)$"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=12, ge=1, le=60),
) -> dict[str, Any]:
    _expire_stale_verifications(db)
    stmt = select(Vendor).where(Vendor.is_active.is_(True))
    if q:
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(Vendor.display_name.ilike(pattern), Vendor.legal_name.ilike(pattern), Vendor.description.ilike(pattern))
        )
    if category_id:
        stmt = stmt.where(
            Vendor.id.in_(select(VendorCategory.vendor_id).where(VendorCategory.category_id == category_id))
        )
    if state or city:
        loc_stmt = select(VendorServiceLocation.vendor_id)
        if state:
            loc_stmt = loc_stmt.where(VendorServiceLocation.state_code == state.strip().upper())
        if city:
            loc_stmt = loc_stmt.where(VendorServiceLocation.city.ilike(city.strip()))
        stmt = stmt.where(Vendor.id.in_(loc_stmt))
    if verified_only:
        stmt = stmt.where(Vendor.verification_status == VerificationStatus.VERIFIED)
    total = int(db.execute(select(func.count()).select_from(stmt.subquery())).scalar_one())
    if sort == "name":
        stmt = stmt.order_by(Vendor.display_name.asc())
    elif sort == "experience":
        stmt = stmt.order_by(Vendor.years_experience.desc(), Vendor.display_name.asc())
    else:
        stmt = stmt.order_by(
            case((Vendor.verification_status == VerificationStatus.VERIFIED, 0), else_=1),
            Vendor.years_experience.desc(),
            Vendor.display_name.asc(),
        )
    rows = list(db.execute(stmt.offset((page - 1) * page_size).limit(page_size)).scalars())
    items = []
    for vendor in rows:
        payload = vendor_public_dict(db, vendor)
        if auth is None:
            for key in ("contact_name", "contact_email", "contact_phone"):
                payload.pop(key, None)
            payload["contact_visible"] = False
        else:
            payload["contact_visible"] = True
        items.append(payload)
    return {"items": items, "total": total, "page": page, "page_size": page_size}


# --------------------------------------------------------------------------- vendor self-service
@router.post("/onboard", status_code=201)
def onboard_vendor(data: VendorCreate, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    vendor = accounts.create_vendor(db, auth, data)
    return vendor_me_dict(db, vendor)


@router.get("/me")
def get_my_vendor(auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    vendor, member = require_vendor(db, auth)
    before = vendor.verification_status
    accounts.refresh_vendor_verification(vendor)
    if vendor.verification_status != before:
        db.commit()
    payload = vendor_me_dict(db, vendor)
    payload["my_role"] = member.role
    return payload


@router.patch("/me")
def update_my_vendor(data: VendorUpdate, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    vendor = accounts.update_vendor(db, auth, data)
    return vendor_me_dict(db, vendor)


@router.get("/me/catalogue")
def list_my_catalogue(auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    vendor, _member = require_vendor(db, auth)
    items = list(
        db.execute(
            select(CatalogueItem).where(CatalogueItem.vendor_id == vendor.id).order_by(CatalogueItem.created_at.desc())
        ).scalars()
    )
    categories = {c.id: c for c in db.execute(select(Category)).scalars()}
    payload = []
    for item in items:
        entry = catalogue_item_dict(item)
        category = categories.get(item.category_id)
        entry["category_name"] = category.name if category else None
        payload.append(entry)
    return {"items": payload, "total": len(payload)}


@router.post("/me/catalogue", status_code=201)
def create_catalogue_item(data: CatalogueItemIn, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    item = accounts.create_catalogue_item(db, auth, data)
    return catalogue_item_dict(item)


@router.patch("/me/catalogue/{item_id}")
def update_catalogue_item(
    item_id: uuid.UUID, data: CatalogueItemUpdate, auth: CurrentAuth, db: DbSession
) -> dict[str, Any]:
    item = accounts.update_catalogue_item(db, auth, item_id, data)
    return catalogue_item_dict(item)


@router.delete("/me/catalogue/{item_id}")
def delete_catalogue_item(item_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, bool]:
    accounts.delete_catalogue_item(db, auth, item_id)
    return {"ok": True}


@router.get("/me/verifications")
def list_my_verifications(auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    vendor, _member = require_vendor(db, auth)
    records = list(
        db.execute(
            select(VendorVerification)
            .where(VendorVerification.vendor_id == vendor.id)
            .order_by(VendorVerification.created_at.desc())
        ).scalars()
    )
    return {"items": [verification_dict(r) for r in records], "total": len(records)}


@router.post("/me/verifications", status_code=201)
async def submit_verification(
    auth: CurrentAuth,
    db: DbSession,
    document_type: str = Form(...),
    document_number: str | None = Form(default=None),
    notes: str | None = Form(default=None),
    file: UploadFile = File(...),
) -> dict[str, Any]:
    # Require vendor admin explicitly so unauthorised uploads fail before reading bytes.
    require_vendor_admin(db, auth, "verification.submit")
    from app.core.config import get_settings

    raw = await file.read(get_settings().max_upload_bytes + 1)
    upload = validate_upload(file.filename or "document", raw)
    record = accounts.submit_verification(
        db, auth, document_type=document_type, document_number=document_number, notes=notes, upload=upload
    )
    return verification_dict(record)


# --------------------------------------------------------------------------- saved vendors (buyer)
@router.get("/saved")
def list_saved_vendors(auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    org, _member = require_org(db, auth)
    rows = db.execute(
        select(Vendor, SavedVendor.created_at)
        .join(SavedVendor, SavedVendor.vendor_id == Vendor.id)
        .where(SavedVendor.organisation_id == org.id, Vendor.is_active.is_(True))
        .order_by(SavedVendor.created_at.desc())
    ).all()
    items = []
    for vendor, saved_at in rows:
        payload = vendor_public_dict(db, vendor)
        payload["saved_at"] = iso(saved_at)
        payload["contact_visible"] = True
        items.append(payload)
    return {"items": items, "total": len(items)}


@router.post("/{vendor_id}/save", status_code=201)
def save_vendor(vendor_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, bool]:
    org, _member = require_org(db, auth)
    vendor = db.get(Vendor, vendor_id)
    if not vendor or not vendor.is_active:
        raise NotFoundError("Vendor not found")
    existing = db.execute(
        select(SavedVendor).where(SavedVendor.organisation_id == org.id, SavedVendor.vendor_id == vendor.id)
    ).scalar_one_or_none()
    if existing:
        raise ConflictError("Vendor is already saved", code="ALREADY_SAVED")
    db.add(SavedVendor(organisation_id=org.id, vendor_id=vendor.id, saved_by=auth.user.id))
    log_audit(
        db,
        action="vendor.saved",
        entity_type="vendor",
        entity_id=vendor.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        vendor_id=vendor.id,
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    return {"saved": True}


@router.delete("/{vendor_id}/save")
def unsave_vendor(vendor_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, bool]:
    org, _member = require_org(db, auth)
    saved = db.execute(
        select(SavedVendor).where(SavedVendor.organisation_id == org.id, SavedVendor.vendor_id == vendor_id)
    ).scalar_one_or_none()
    if not saved:
        raise NotFoundError("Saved vendor not found")
    db.delete(saved)
    log_audit(
        db,
        action="vendor.unsaved",
        entity_type="vendor",
        entity_id=vendor_id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        vendor_id=vendor_id,
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    return {"saved": False}


# --------------------------------------------------------------------------- public vendor profile
@router.get("/{vendor_id}/reviews")
def get_vendor_reviews(
    vendor_id: uuid.UUID,
    db: DbSession,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=50),
) -> dict[str, Any]:
    """Reviews are only possible on completed purchase orders, so every entry is tied to a real order."""
    from app.models.award import Review
    from app.services.serializers import vendor_rating

    vendor = db.get(Vendor, vendor_id)
    if not vendor or not vendor.is_active:
        raise NotFoundError("Vendor not found")
    avg, count = vendor_rating(db, vendor.id)
    base = select(Review).where(Review.vendor_id == vendor.id, Review.comment.is_not(None))
    total = int(db.execute(select(func.count()).select_from(base.subquery())).scalar_one())
    rows = list(
        db.execute(base.order_by(Review.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).scalars()
    )
    items = []
    for review in rows:
        from app.models.award import PurchaseOrder

        po = db.get(PurchaseOrder, review.purchase_order_id)
        org = db.get(__import__("app.models.core", fromlist=["Organisation"]).Organisation, review.organisation_id)
        items.append(
            {
                "id": str(review.id),
                "rating": review.rating,
                "title": review.title,
                "comment": review.comment,
                "reviewer_organisation": org.name if org else None,
                "order_reference": po.po_number if po else None,
                "verified_purchase": bool(po and po.status == "completed"),
                "created_at": iso(review.created_at),
            }
        )
    return {
        "average": avg,
        "count": count,
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "note": "Only buyers with a completed order can leave a review.",
    }


@router.get("/{vendor_id}")
def get_vendor(vendor_id: uuid.UUID, db: DbSession, auth: OptionalAuth) -> dict[str, Any]:
    vendor = db.get(Vendor, vendor_id)
    if not vendor or not vendor.is_active:
        raise NotFoundError("Vendor not found")
    before = vendor.verification_status
    accounts.refresh_vendor_verification(vendor)
    if vendor.verification_status != before:
        db.commit()
    payload = vendor_public_dict(db, vendor)
    catalogue = list(
        db.execute(
            select(CatalogueItem)
            .where(CatalogueItem.vendor_id == vendor.id, CatalogueItem.is_active.is_(True))
            .order_by(CatalogueItem.created_at.desc())
        ).scalars()
    )
    payload["catalogue"] = [catalogue_item_dict(i) for i in catalogue]
    payload["business_type"] = vendor.business_type.value
    if auth is None:
        for key in ("contact_name", "contact_email", "contact_phone"):
            payload.pop(key, None)
        payload["contact_visible"] = False
    else:
        payload["contact_visible"] = True
    if auth is not None and auth.user.account_type.value == "buyer":
        from app.services.access import get_org_for_user

        found = get_org_for_user(db, auth.user.id)
        if found:
            payload["is_saved"] = (
                db.execute(
                    select(SavedVendor.id).where(
                        SavedVendor.organisation_id == found[0].id, SavedVendor.vendor_id == vendor.id
                    )
                ).first()
                is not None
            )
    return payload
