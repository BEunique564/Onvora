"""Tamper-evident audit logging.

Every sensitive action appends a row whose ``event_hash`` commits to the previous
row's hash (SHA-256 chain). A single-row ``audit_chain_state`` table locked with
``SELECT ... FOR UPDATE`` serialises concurrent writers.
"""

from __future__ import annotations

import hashlib
import json
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.core.clock import utcnow
from app.models.comms import AuditChainState, AuditLog


def _iso(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    return dt.astimezone(UTC).isoformat()


def compute_event_hash(
    *,
    prev_hash: str,
    seq: int,
    occurred_at: datetime,
    actor_user_id: uuid.UUID | str | None,
    actor_role: str | None,
    organisation_id: uuid.UUID | str | None,
    vendor_id: uuid.UUID | str | None,
    action: str,
    entity_type: str,
    entity_id: str | None,
    meta: dict[str, Any],
) -> str:
    payload = {
        "seq": seq,
        "occurred_at": _iso(occurred_at),
        "actor_user_id": str(actor_user_id) if actor_user_id else None,
        "actor_role": actor_role,
        "organisation_id": str(organisation_id) if organisation_id else None,
        "vendor_id": str(vendor_id) if vendor_id else None,
        "action": action,
        "entity_type": entity_type,
        "entity_id": entity_id,
        "metadata": meta or {},
    }
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256((prev_hash + "|" + canonical).encode("utf-8")).hexdigest()


def log_audit(
    db: Session,
    *,
    action: str,
    entity_type: str,
    entity_id: str | uuid.UUID | None = None,
    actor_user_id: uuid.UUID | None = None,
    actor_role: str | None = None,
    organisation_id: uuid.UUID | None = None,
    vendor_id: uuid.UUID | None = None,
    meta: dict[str, Any] | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> AuditLog:
    """Append an audit event inside the caller's transaction (flushed, not committed)."""
    db.execute(
        pg_insert(AuditChainState)
        .values(id=1, last_seq=0, last_hash="0" * 64)
        .on_conflict_do_nothing(index_elements=["id"])
    )
    state = db.execute(select(AuditChainState).where(AuditChainState.id == 1).with_for_update()).scalar_one()

    seq = state.last_seq + 1
    occurred_at = utcnow()
    entity = str(entity_id) if entity_id is not None else None
    clean_meta = meta or {}
    event_hash = compute_event_hash(
        prev_hash=state.last_hash,
        seq=seq,
        occurred_at=occurred_at,
        actor_user_id=actor_user_id,
        actor_role=actor_role,
        organisation_id=organisation_id,
        vendor_id=vendor_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity,
        meta=clean_meta,
    )
    row = AuditLog(
        seq=seq,
        occurred_at=occurred_at,
        actor_user_id=actor_user_id,
        actor_role=actor_role,
        organisation_id=organisation_id,
        vendor_id=vendor_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity,
        ip_address=ip_address,
        user_agent=(user_agent or "")[:300] or None,
        meta=clean_meta,
        prev_hash=state.last_hash,
        event_hash=event_hash,
    )
    db.add(row)
    state.last_seq = seq
    state.last_hash = event_hash
    db.flush()
    return row


def verify_audit_chain(db: Session) -> dict[str, Any]:
    """Recompute the full hash chain and report the first inconsistency, if any."""
    rows = db.execute(select(AuditLog).order_by(AuditLog.seq.asc())).scalars().all()
    prev = "0" * 64
    expected_seq = 1
    for row in rows:
        if row.seq != expected_seq or row.prev_hash != prev:
            return {"valid": False, "checked": expected_seq - 1, "first_invalid_seq": row.seq}
        expected = compute_event_hash(
            prev_hash=row.prev_hash,
            seq=row.seq,
            occurred_at=row.occurred_at,
            actor_user_id=row.actor_user_id,
            actor_role=row.actor_role,
            organisation_id=row.organisation_id,
            vendor_id=row.vendor_id,
            action=row.action,
            entity_type=row.entity_type,
            entity_id=row.entity_id,
            meta=row.meta or {},
        )
        if expected != row.event_hash:
            return {"valid": False, "checked": expected_seq - 1, "first_invalid_seq": row.seq}
        prev = row.event_hash
        expected_seq += 1
    return {"valid": True, "checked": len(rows), "first_invalid_seq": None, "head_hash": prev}
