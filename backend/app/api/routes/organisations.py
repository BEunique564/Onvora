"""Buyer organisation profile, team members and invitations."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Request
from sqlalchemy import select

from app.api.deps import CurrentAuth, DbSession
from app.core.config import get_settings
from app.core.errors import NotFoundError
from app.models.core import OrganisationInvitation, OrganisationMember, User
from app.models.enums import InvitationStatus, MemberStatus
from app.schemas.core import InvitationCreate, MemberRoleUpdate, OrganisationCreate, OrganisationUpdate
from app.services import accounts
from app.services.access import ORG_PERMISSIONS, require_org, require_org_admin
from app.services.serializers import iso, member_dict, org_dict

router = APIRouter(prefix="/organisations", tags=["organisations"])


def invitation_dict(inv: OrganisationInvitation, *, invited_by_name: str | None = None) -> dict[str, Any]:
    return {
        "id": str(inv.id),
        "email": inv.email,
        "role": inv.role.value,
        "status": inv.status.value,
        "invited_by_name": invited_by_name,
        "expires_at": iso(inv.expires_at),
        "accepted_at": iso(inv.accepted_at),
        "created_at": iso(inv.created_at),
    }


@router.post("", status_code=201)
def create_organisation(data: OrganisationCreate, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    org = accounts.create_organisation(db, auth, data)
    return org_dict(db, org)


@router.get("/me")
def get_my_organisation(auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    org, member = require_org(db, auth)
    payload = org_dict(db, org)
    payload["my_role"] = member.role.value
    payload["my_permissions"] = sorted(ORG_PERMISSIONS[member.role])
    return payload


@router.patch("/me")
def update_my_organisation(data: OrganisationUpdate, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    org = accounts.update_organisation(db, auth, data)
    return org_dict(db, org)


@router.get("/me/members")
def list_members(auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    org, member = require_org(db, auth)
    rows = db.execute(
        select(OrganisationMember, User)
        .join(User, User.id == OrganisationMember.user_id)
        .where(OrganisationMember.organisation_id == org.id, OrganisationMember.status == MemberStatus.ACTIVE)
        .order_by(OrganisationMember.joined_at.asc())
    ).all()
    items = []
    for m, u in rows:
        entry = member_dict(m, u)
        entry["is_self"] = m.user_id == auth.user.id
        items.append(entry)
    invitations: list[dict[str, Any]] = []
    if member.role.value == "org_admin":
        inv_rows = db.execute(
            select(OrganisationInvitation)
            .where(
                OrganisationInvitation.organisation_id == org.id,
                OrganisationInvitation.status == InvitationStatus.PENDING,
            )
            .order_by(OrganisationInvitation.created_at.desc())
        ).scalars()
        for inv in inv_rows:
            inviter = db.get(User, inv.invited_by) if inv.invited_by else None
            invitations.append(invitation_dict(inv, invited_by_name=inviter.full_name if inviter else None))
    return {"items": items, "invitations": invitations, "my_role": member.role.value}


@router.post("/me/invitations", status_code=201)
def invite_member(data: InvitationCreate, request: Request, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    invitation, raw_token = accounts.invite_member(db, auth, data)
    settings = get_settings()
    payload: dict[str, Any] = {"invitation": invitation_dict(invitation, invited_by_name=auth.user.full_name)}
    if settings.env != "production":
        # Development/demo convenience only: production invitations are delivered by email.
        payload["invite_link"] = f"{settings.frontend_url.rstrip('/')}/invite/{raw_token}"
    return payload


@router.delete("/me/invitations/{invitation_id}")
def revoke_invitation(invitation_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, bool]:
    org, _member = require_org_admin(db, auth, "org.invite")
    invitation = db.get(OrganisationInvitation, invitation_id)
    if not invitation or invitation.organisation_id != org.id:
        raise NotFoundError("Invitation not found")
    if invitation.status != InvitationStatus.PENDING:
        raise NotFoundError("Invitation is no longer pending")
    invitation.status = InvitationStatus.REVOKED
    from app.services.audit import log_audit

    log_audit(
        db,
        action="organisation.invitation_revoked",
        entity_type="organisation_invitation",
        entity_id=invitation.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        meta={"email": invitation.email},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    return {"ok": True}


@router.patch("/me/members/{member_id}")
def change_member_role(
    member_id: uuid.UUID, data: MemberRoleUpdate, auth: CurrentAuth, db: DbSession
) -> dict[str, Any]:
    member = accounts.change_member_role(db, auth, member_id, data.role)
    user = db.get(User, member.user_id)
    return member_dict(member, user)


@router.delete("/me/members/{member_id}")
def remove_member(member_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, bool]:
    accounts.remove_member(db, auth, member_id)
    return {"ok": True}
