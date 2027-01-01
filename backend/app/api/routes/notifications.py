"""In-app notifications for the signed-in user."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Query
from sqlalchemy import func, select, update

from app.api.deps import CurrentAuth, DbSession
from app.core.clock import utcnow
from app.core.errors import NotFoundError
from app.models.comms import Notification
from app.services.serializers import iso

router = APIRouter(prefix="/notifications", tags=["notifications"])


def notification_dict(row: Notification) -> dict[str, Any]:
    return {
        "id": str(row.id),
        "type": row.type.value,
        "title": row.title,
        "body": row.body,
        "link": row.link,
        "entity_type": row.entity_type,
        "entity_id": row.entity_id,
        "read_at": iso(row.read_at),
        "is_read": row.read_at is not None,
        "created_at": iso(row.created_at),
    }


@router.get("")
def list_notifications(
    auth: CurrentAuth,
    db: DbSession,
    unread_only: bool = False,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
) -> dict[str, Any]:
    base = select(Notification).where(Notification.user_id == auth.user.id)
    if unread_only:
        base = base.where(Notification.read_at.is_(None))
    total = int(db.execute(select(func.count()).select_from(base.subquery())).scalar_one())
    unread = int(
        db.execute(
            select(func.count(Notification.id)).where(
                Notification.user_id == auth.user.id, Notification.read_at.is_(None)
            )
        ).scalar_one()
    )
    rows = list(
        db.execute(
            base.order_by(Notification.created_at.desc()).offset((page - 1) * page_size).limit(page_size)
        ).scalars()
    )
    return {
        "items": [notification_dict(r) for r in rows],
        "total": total,
        "unread_count": unread,
        "page": page,
        "page_size": page_size,
    }


@router.post("/{notification_id}/read")
def mark_read(notification_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    row = db.execute(
        select(Notification).where(Notification.id == notification_id, Notification.user_id == auth.user.id)
    ).scalar_one_or_none()
    if not row:
        raise NotFoundError("Notification not found")
    if row.read_at is None:
        row.read_at = utcnow()
        db.commit()
        db.refresh(row)
    return notification_dict(row)


@router.post("/read-all")
def mark_all_read(auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    result = db.execute(
        update(Notification)
        .where(Notification.user_id == auth.user.id, Notification.read_at.is_(None))
        .values(read_at=utcnow())
    )
    db.commit()
    return {"ok": True, "updated": int(result.rowcount or 0)}
