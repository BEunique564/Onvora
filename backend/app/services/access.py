"""Permission matrices and tenant-scoped access helpers.

Roles are always resolved from the database on every request; the client never
proves access by sending an organisation or vendor id.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ForbiddenError, NotFoundError
from app.models.core import Organisation, OrganisationMember, User
from app.models.enums import AccountType, AdminScope, MemberStatus, OrgMemberRole
from app.models.vendor import Vendor, VendorMember


@dataclass
class AuthContext:
    user: User
    via_cookie: bool = False
    ip_address: str | None = None
    user_agent: str | None = None
    request_id: str | None = None

    @property
    def role_label(self) -> str:
        if self.user.account_type == AccountType.ADMIN:
            return f"admin:{self.user.admin_scope.value if self.user.admin_scope else 'none'}"
        return self.user.account_type.value

    @classmethod
    def from_request(cls, request: Request, user: User, via_cookie: bool) -> AuthContext:
        forwarded = request.headers.get("x-forwarded-for")
        ip = forwarded.split(",")[0].strip() if forwarded else (request.client.host if request.client else None)
        return cls(
            user=user,
            via_cookie=via_cookie,
            ip_address=ip,
            user_agent=request.headers.get("user-agent"),
            request_id=getattr(request.state, "request_id", None),
        )


ORG_ADMIN_PERMISSIONS = {
    "org.manage",
    "org.invite",
    "request.create",
    "request.edit",
    "request.publish",
    "request.invite",
    "request.close",
    "request.cancel",
    "request.award",
    "quotation.view",
    "quotation.compare",
    "negotiation.manage",
    "order.view",
    "milestone.confirm",
    "payment.record",
    "review.create",
    "dispute.create",
    "dispute.withdraw",
}

ORG_MEMBER_PERMISSIONS = {
    "request.create",
    "request.edit",
    "request.publish",
    "request.invite",
    "request.close",
    "quotation.view",
    "quotation.compare",
    "negotiation.manage",
    "order.view",
    "dispute.create",
}

ORG_PERMISSIONS = {
    OrgMemberRole.ORG_ADMIN: ORG_ADMIN_PERMISSIONS,
    OrgMemberRole.ORG_MEMBER: ORG_MEMBER_PERMISSIONS,
}

VENDOR_PERMISSIONS = {
    "vendor.manage",
    "catalogue.manage",
    "verification.submit",
    "opportunity.view",
    "quotation.submit",
    "quotation.withdraw",
    "negotiation.manage",
    "order.view",
    "order.acknowledge",
    "milestone.update",
    "invoice.create",
    "payment.confirm",
    "dispute.create",
    "dispute.withdraw",
}

ADMIN_SCOPE_PERMISSIONS = {
    AdminScope.OWNER: {
        "admin.monitor",
        "admin.verifications",
        "admin.users",
        "admin.disputes",
        "admin.finance",
        "admin.audit",
        "admin.matching",
    },
    AdminScope.VERIFICATION: {"admin.monitor", "admin.verifications"},
    AdminScope.SUPPORT: {"admin.monitor"},
    AdminScope.DISPUTES: {"admin.monitor", "admin.disputes"},
    AdminScope.FINANCE: {"admin.monitor", "admin.finance"},
}


def permissions_for_user(db: Session, user: User) -> list[str]:
    if user.account_type == AccountType.BUYER:
        member = db.execute(
            select(OrganisationMember).where(
                OrganisationMember.user_id == user.id, OrganisationMember.status == MemberStatus.ACTIVE
            )
        ).scalar_one_or_none()
        if not member:
            return []
        return sorted(ORG_PERMISSIONS[member.role])
    if user.account_type == AccountType.VENDOR:
        vendor_member = db.execute(select(VendorMember).where(VendorMember.user_id == user.id)).scalar_one_or_none()
        return sorted(VENDOR_PERMISSIONS) if vendor_member else []
    if user.account_type == AccountType.ADMIN and user.admin_scope:
        return sorted(ADMIN_SCOPE_PERMISSIONS[user.admin_scope])
    return []


def require_account_type(auth: AuthContext, *types: AccountType) -> None:
    if auth.user.account_type not in types:
        raise ForbiddenError("Your account type is not allowed to perform this action")


def get_org_for_user(db: Session, user_id: uuid.UUID) -> tuple[Organisation, OrganisationMember] | None:
    row = db.execute(
        select(Organisation, OrganisationMember)
        .join(OrganisationMember, OrganisationMember.organisation_id == Organisation.id)
        .where(OrganisationMember.user_id == user_id, OrganisationMember.status == MemberStatus.ACTIVE)
    ).first()
    return (row[0], row[1]) if row else None


def require_org(
    db: Session, auth: AuthContext, permission: str | None = None
) -> tuple[Organisation, OrganisationMember]:
    if auth.user.account_type != AccountType.BUYER:
        raise ForbiddenError("Only buyer organisation accounts can access this resource")
    found = get_org_for_user(db, auth.user.id)
    if not found:
        raise ForbiddenError("Complete your organisation onboarding first", code="ONBOARDING_REQUIRED")
    org, member = found
    if permission and permission not in ORG_PERMISSIONS[member.role]:
        raise ForbiddenError("You do not have permission to perform this action")
    return org, member


def get_vendor_for_user(db: Session, user_id: uuid.UUID) -> tuple[Vendor, VendorMember] | None:
    row = db.execute(
        select(Vendor, VendorMember)
        .join(VendorMember, VendorMember.vendor_id == Vendor.id)
        .where(VendorMember.user_id == user_id)
    ).first()
    return (row[0], row[1]) if row else None


def require_vendor(db: Session, auth: AuthContext, permission: str | None = None) -> tuple[Vendor, VendorMember]:
    if auth.user.account_type != AccountType.VENDOR:
        raise ForbiddenError("Only vendor accounts can access this resource")
    found = get_vendor_for_user(db, auth.user.id)
    if not found:
        raise ForbiddenError("Complete your vendor onboarding first", code="ONBOARDING_REQUIRED")
    vendor, member = found
    if permission and permission not in VENDOR_PERMISSIONS:
        raise ForbiddenError("You do not have permission to perform this action")
    if member.role not in {"vendor_admin", "vendor_member"}:
        raise ForbiddenError("Invalid vendor membership")
    return vendor, member


def require_vendor_admin(db: Session, auth: AuthContext, permission: str | None = None) -> tuple[Vendor, VendorMember]:
    vendor, member = require_vendor(db, auth, permission)
    if member.role != "vendor_admin":
        raise ForbiddenError("Only a vendor administrator can perform this action")
    return vendor, member


def require_admin(auth: AuthContext, *permissions: str) -> None:
    """Require an admin whose scope grants at least one of ``permissions``."""
    if auth.user.account_type != AccountType.ADMIN or not auth.user.admin_scope:
        raise ForbiddenError("Administrator access required")
    granted = ADMIN_SCOPE_PERMISSIONS.get(auth.user.admin_scope, set())
    if not any(p in granted for p in permissions):
        raise ForbiddenError("Your administrator role does not include this permission")


def require_org_admin(
    db: Session, auth: AuthContext, permission: str | None = None
) -> tuple[Organisation, OrganisationMember]:
    org, member = require_org(db, auth, permission)
    if member.role != OrgMemberRole.ORG_ADMIN:
        raise ForbiddenError("Only an organisation administrator can perform this action")
    return org, member


def get_owned_request_else_404(db: Session, org_id: uuid.UUID, request_id: uuid.UUID):
    from app.models.request import ProcurementRequest

    req = db.execute(
        select(ProcurementRequest).where(
            ProcurementRequest.id == request_id, ProcurementRequest.organisation_id == org_id
        )
    ).scalar_one_or_none()
    if not req:
        # 404 (not 403) avoids confirming existence of other tenants' records.
        raise NotFoundError("Request not found")
    return req


def not_found(entity: str = "Resource") -> NotFoundError:
    return NotFoundError(f"{entity} not found")
