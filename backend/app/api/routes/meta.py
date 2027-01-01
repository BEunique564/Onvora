"""Public metadata: categories, Indian states, landing statistics and platform config."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter
from sqlalchemy import func, select

from app.api.deps import DbSession
from app.core.config import get_settings
from app.core.validators import GST_STATE_CODES, INDIAN_STATES
from app.models.core import Category, Organisation
from app.models.enums import RequestStatus, RequestVisibility, VerificationStatus
from app.models.request import ProcurementRequest
from app.models.vendor import Vendor
from app.services import requests as request_service
from app.services.files import ALLOWED_EXTENSIONS, EXTENSION_CONTENT_TYPES
from app.services.serializers import category_dict

router = APIRouter(prefix="/meta", tags=["meta"])


@router.get("/categories")
def list_categories(db: DbSession) -> dict[str, Any]:
    rows = list(
        db.execute(
            select(Category)
            .where(Category.is_active.is_(True))
            .order_by(Category.sort_order.asc(), Category.name.asc())
        ).scalars()
    )
    return {"items": [category_dict(c) for c in rows], "total": len(rows)}


@router.get("/states")
def list_states() -> dict[str, Any]:
    return {"items": INDIAN_STATES, "gst_state_codes": GST_STATE_CODES}


@router.get("/config")
def public_config() -> dict[str, Any]:
    settings = get_settings()
    return {
        "max_upload_bytes": settings.max_upload_bytes,
        "allowed_extensions": sorted(ALLOWED_EXTENSIONS),
        "content_types": EXTENSION_CONTENT_TYPES,
        "file_url_ttl_seconds": settings.file_url_ttl_seconds,
        "frontend_url": settings.frontend_url,
        "demo_mode": not settings.is_production,
        "google_enabled": settings.google_enabled,
        "google_client_id": settings.google_client_id if settings.google_enabled else None,
        "otp_enabled": settings.email_delivery_enabled or settings.otp_demo_mode or not settings.is_production,
        "otp_demo_mode": settings.otp_demo_mode,
    }


@router.get("/landing")
def landing(db: DbSession) -> dict[str, Any]:
    """Real platform counts for the landing page. No inflated or fabricated metrics."""
    request_service.expire_overdue_requests(db)
    verified_vendors = int(
        db.execute(
            select(func.count(Vendor.id)).where(
                Vendor.is_active.is_(True), Vendor.verification_status == VerificationStatus.VERIFIED
            )
        ).scalar_one()
    )
    total_vendors = int(db.execute(select(func.count(Vendor.id)).where(Vendor.is_active.is_(True))).scalar_one())
    open_requests = int(
        db.execute(
            select(func.count(ProcurementRequest.id)).where(
                ProcurementRequest.status == RequestStatus.OPEN,
                ProcurementRequest.visibility != RequestVisibility.PRIVATE,
            )
        ).scalar_one()
    )
    awarded_requests = int(
        db.execute(
            select(func.count(ProcurementRequest.id)).where(ProcurementRequest.status == RequestStatus.AWARDED)
        ).scalar_one()
    )
    categories = int(db.execute(select(func.count(Category.id)).where(Category.is_active.is_(True))).scalar_one())
    orgs = int(db.execute(select(func.count(Organisation.id))).scalar_one())
    locations = request_service.site_wide_vendor_locations_summary(db)
    states_covered = len({row["state_code"] for row in locations if row.get("state_code")})
    return {
        "stats": {
            "verified_vendors": verified_vendors,
            "total_vendors": total_vendors,
            "open_requirements": open_requests,
            "awarded_requirements": awarded_requests,
            "categories": categories,
            "buyer_organisations": orgs,
            "states_with_vendor_presence": states_covered,
        },
        "vendor_locations": locations[:12],
        "note": "Live counts computed from the ONVORA database. New deployments start at zero.",
    }
