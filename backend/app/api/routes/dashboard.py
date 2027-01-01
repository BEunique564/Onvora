"""Role-specific dashboard and analytics endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from app.api.deps import CurrentAuth, DbSession
from app.services import dashboards as dashboard_service

router = APIRouter(tags=["dashboard"])


@router.get("/dashboard/buyer")
def buyer_dashboard(auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    return dashboard_service.buyer_dashboard(db, auth)


@router.get("/dashboard/vendor")
def vendor_dashboard(auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    return dashboard_service.vendor_dashboard(db, auth)


@router.get("/analytics/buyer")
def buyer_analytics(auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    return dashboard_service.buyer_analytics(db, auth)


@router.get("/analytics/vendor")
def vendor_analytics(auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    return dashboard_service.vendor_analytics(db, auth)
