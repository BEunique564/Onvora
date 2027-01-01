"""Authentication, buyer organisation onboarding, members, vendor onboarding and catalogue."""

from __future__ import annotations

import hashlib
import secrets
import uuid
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.clock import utcnow
from app.core.config import get_settings
from app.core.errors import AuthError, ConflictError, ForbiddenError, NotFoundError, ValidationError
from app.core.security import (
    create_access_token,
    decrypt_sensitive,
    encrypt_sensitive,
    generate_refresh_token,
    hash_password,
    hash_token,
    password_needs_rehash,
    verify_password,
)
from app.models.core import (
    Category,
    Organisation,
    OrganisationCategory,
    OrganisationInvitation,
    OrganisationMember,
    RefreshToken,
    User,
)
from app.models.enums import (
    AccountType,
    DocumentKind,
    InvitationStatus,
    MemberStatus,
    NotificationType,
    OrgMemberRole,
    VerificationDocType,
    VerificationStatus,
)
from app.models.vendor import (
    CatalogueItem,
    Vendor,
    VendorCategory,
    VendorMember,
    VendorServiceLocation,
    VendorVerification,
)
from app.schemas.core import (
    CatalogueItemIn,
    CatalogueItemUpdate,
    InvitationCreate,
    OrganisationCreate,
    OrganisationUpdate,
    RegisterIn,
    ServiceLocationIn,
    UpdateMeIn,
    VendorCreate,
    VendorUpdate,
)
from app.services.access import (
    AuthContext,
    get_org_for_user,
    get_vendor_for_user,
    require_org_admin,
    require_vendor_admin,
)
from app.services.audit import log_audit
from app.services.files import ValidatedUpload, store_document
from app.services.notifications import notify_org_admins, send_email

MAX_FAILED_LOGINS = 5
LOCKOUT_MINUTES = 15

# Pre-computed hash used to equalise timing for unknown email addresses.
_DUMMY_HASH = hash_password("onvora-dummy-password-for-timing-only")


@dataclass
class IssuedSession:
    user: User
    access_token: str
    refresh_token: str
    access_max_age: int
    refresh_max_age: int


def _revoke_all_refresh_tokens(db: Session, user_id: uuid.UUID, *, family_id: uuid.UUID | None = None) -> None:
    now = utcnow()
    stmt = update(RefreshToken).where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
    if family_id is not None:
        stmt = stmt.where(RefreshToken.family_id == family_id)
    db.execute(stmt.values(revoked_at=now))


def issue_session(
    db: Session,
    user: User,
    *,
    ip_address: str | None,
    user_agent: str | None,
    family_id: uuid.UUID | None = None,
) -> IssuedSession:
    settings = get_settings()
    access_token, access_ttl = create_access_token(user.id, user.token_version)
    raw_refresh, refresh_hash = generate_refresh_token()
    refresh_ttl_days = settings.refresh_token_ttl_days
    db.add(
        RefreshToken(
            user_id=user.id,
            family_id=family_id or uuid.uuid4(),
            token_hash=refresh_hash,
            expires_at=utcnow() + timedelta(days=refresh_ttl_days),
            user_agent=(user_agent or "")[:300] or None,
            ip_address=ip_address,
        )
    )
    return IssuedSession(
        user=user,
        access_token=access_token,
        refresh_token=raw_refresh,
        access_max_age=access_ttl,
        refresh_max_age=refresh_ttl_days * 24 * 3600,
    )


def register_user(db: Session, data: RegisterIn, *, ip_address: str | None, user_agent: str | None) -> IssuedSession:
    existing = db.execute(select(User).where(User.email == data.email)).scalar_one_or_none()
    if existing:
        raise ConflictError("An account with this email already exists", code="EMAIL_TAKEN")
    user = User(
        email=data.email,
        password_hash=hash_password(data.password),
        full_name=data.full_name,
        phone=data.phone,
        account_type=AccountType(data.account_type),
        is_active=True,
    )
    db.add(user)
    db.flush()
    log_audit(
        db,
        action="auth.register",
        entity_type="user",
        entity_id=user.id,
        actor_user_id=user.id,
        actor_role=user.account_type.value,
        meta={"account_type": data.account_type},
        ip_address=ip_address,
        user_agent=user_agent,
    )
    session = issue_session(db, user, ip_address=ip_address, user_agent=user_agent)
    db.commit()
    return session


def login_user(
    db: Session, *, email: str, password: str, ip_address: str | None, user_agent: str | None
) -> IssuedSession:
    user = db.execute(select(User).where(User.email == email.strip().lower())).scalar_one_or_none()
    now = utcnow()
    if not user:
        verify_password(password, _DUMMY_HASH)
        raise AuthError("Invalid email or password", code="INVALID_CREDENTIALS")
    if user.locked_until and user.locked_until > now:
        retry = int((user.locked_until - now).total_seconds())
        raise AuthError(
            "Too many failed attempts. This account is temporarily locked.",
            code="ACCOUNT_LOCKED",
            details={"retry_after_seconds": max(retry, 1)},
        )
    if not verify_password(password, user.password_hash):
        user.failed_login_attempts += 1
        if user.failed_login_attempts >= MAX_FAILED_LOGINS:
            user.locked_until = now + timedelta(minutes=LOCKOUT_MINUTES)
            user.failed_login_attempts = 0
            log_audit(
                db,
                action="auth.account_locked",
                entity_type="user",
                entity_id=user.id,
                actor_user_id=user.id,
                actor_role=user.account_type.value,
                ip_address=ip_address,
                user_agent=user_agent,
            )
        db.commit()
        raise AuthError("Invalid email or password", code="INVALID_CREDENTIALS")
    if not user.is_active:
        raise ForbiddenError("This account has been deactivated. Contact ONVORA support.", code="ACCOUNT_DISABLED")
    if password_needs_rehash(user.password_hash):
        user.password_hash = hash_password(password)
    user.failed_login_attempts = 0
    user.locked_until = None
    user.last_login_at = now
    log_audit(
        db,
        action="auth.login",
        entity_type="user",
        entity_id=user.id,
        actor_user_id=user.id,
        actor_role=user.account_type.value,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    session = issue_session(db, user, ip_address=ip_address, user_agent=user_agent)
    db.commit()
    return session


def refresh_session(
    db: Session, raw_token: str | None, *, ip_address: str | None, user_agent: str | None
) -> IssuedSession:
    if not raw_token:
        raise AuthError("Refresh token missing", code="REFRESH_TOKEN_MISSING")
    token_hash = hash_token(raw_token)
    row = db.execute(
        select(RefreshToken).where(RefreshToken.token_hash == token_hash).with_for_update()
    ).scalar_one_or_none()
    if not row:
        raise AuthError("Invalid refresh token", code="INVALID_REFRESH_TOKEN")
    now = utcnow()
    if row.revoked_at is not None:
        # Reuse of an already-rotated token: revoke the whole family.
        _revoke_all_refresh_tokens(db, row.user_id, family_id=row.family_id)
        log_audit(
            db,
            action="auth.refresh_reuse_detected",
            entity_type="user",
            entity_id=row.user_id,
            actor_user_id=row.user_id,
            actor_role="unknown",
            meta={"family_id": str(row.family_id)},
            ip_address=ip_address,
            user_agent=user_agent,
        )
        db.commit()
        raise AuthError("Session reuse detected. Please sign in again.", code="REFRESH_REUSE_DETECTED")
    if row.expires_at <= now:
        raise AuthError("Session has expired. Please sign in again.", code="REFRESH_TOKEN_EXPIRED")
    user = db.get(User, row.user_id)
    if not user or not user.is_active:
        raise AuthError("Account is not available", code="INVALID_REFRESH_TOKEN")
    # Rotate: revoke old, issue new in the same family.
    new_raw, new_hash = generate_refresh_token()
    settings = get_settings()
    row.revoked_at = now
    row.replaced_by_hash = new_hash
    access_token, access_ttl = create_access_token(user.id, user.token_version)
    db.add(
        RefreshToken(
            user_id=user.id,
            family_id=row.family_id,
            token_hash=new_hash,
            expires_at=now + timedelta(days=settings.refresh_token_ttl_days),
            user_agent=(user_agent or "")[:300] or None,
            ip_address=ip_address,
        )
    )
    db.commit()
    return IssuedSession(
        user=user,
        access_token=access_token,
        refresh_token=new_raw,
        access_max_age=access_ttl,
        refresh_max_age=settings.refresh_token_ttl_days * 24 * 3600,
    )


def logout_session(db: Session, raw_token: str | None) -> None:
    if not raw_token:
        return
    row = db.execute(select(RefreshToken).where(RefreshToken.token_hash == hash_token(raw_token))).scalar_one_or_none()
    if row and row.revoked_at is None:
        row.revoked_at = utcnow()
    db.commit()


def update_me(db: Session, auth: AuthContext, data: UpdateMeIn) -> User:
    user = auth.user
    changed: dict[str, Any] = {}
    if data.full_name is not None:
        cleaned = " ".join(data.full_name.split())
        if len(cleaned) < 2:
            raise ValidationError("Enter your full name")
        user.full_name = cleaned
        changed["full_name"] = cleaned
    if data.phone is not None:
        user.phone = data.phone
        changed["phone"] = data.phone
    log_audit(
        db,
        action="auth.profile_updated",
        entity_type="user",
        entity_id=user.id,
        actor_user_id=user.id,
        actor_role=auth.role_label,
        meta=changed,
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(user)
    return user


def change_password(db: Session, auth: AuthContext, *, current_password: str, new_password: str) -> None:
    user = auth.user
    if not verify_password(current_password, user.password_hash):
        raise ValidationError("Current password is incorrect", code="INVALID_CURRENT_PASSWORD")
    if verify_password(new_password, user.password_hash):
        raise ValidationError("New password must be different from the current password", code="PASSWORD_REUSED")
    user.password_hash = hash_password(new_password)
    user.token_version += 1
    _revoke_all_refresh_tokens(db, user.id)
    log_audit(
        db,
        action="auth.password_changed",
        entity_type="user",
        entity_id=user.id,
        actor_user_id=user.id,
        actor_role=auth.role_label,
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()


# --------------------------------------------------------------------------- buyer organisation
def _validate_category_ids(db: Session, category_ids: list[uuid.UUID]) -> list[uuid.UUID]:
    unique = list(dict.fromkeys(category_ids))
    if not unique:
        raise ValidationError("Select at least one procurement category")
    found = set(db.execute(select(Category.id).where(Category.id.in_(unique), Category.is_active.is_(True))).scalars())
    if len(found) != len(unique):
        raise ValidationError("One or more selected categories are invalid", code="INVALID_CATEGORY")
    return unique


def _assert_gstin_available(
    db: Session, gstin: str | None, *, exclude_org: uuid.UUID | None = None, exclude_vendor: uuid.UUID | None = None
) -> None:
    if not gstin:
        return
    org_stmt = select(Organisation.id).where(Organisation.gstin == gstin)
    vendor_stmt = select(Vendor.id).where(Vendor.gstin == gstin)
    if exclude_org:
        org_stmt = org_stmt.where(Organisation.id != exclude_org)
    if exclude_vendor:
        vendor_stmt = vendor_stmt.where(Vendor.id != exclude_vendor)
    if db.execute(org_stmt).first() or db.execute(vendor_stmt).first():
        raise ConflictError("This GSTIN is already registered on ONVORA", code="GSTIN_TAKEN")


def create_organisation(db: Session, auth: AuthContext, data: OrganisationCreate) -> Organisation:
    if auth.user.account_type != AccountType.BUYER:
        raise ForbiddenError("Only buyer accounts can create an organisation")
    if get_org_for_user(db, auth.user.id):
        raise ConflictError("Your account already belongs to an organisation", code="ORG_ALREADY_EXISTS")
    category_ids = _validate_category_ids(db, data.category_ids) if data.category_ids else []
    _assert_gstin_available(db, data.gstin)
    org = Organisation(
        name=data.name.strip(),
        legal_name=(data.legal_name or data.name).strip(),
        org_type=data.org_type,
        industry=data.industry.strip(),
        business_size=data.business_size,
        gstin=data.gstin,
        pan_encrypted=encrypt_sensitive(data.pan) if data.pan else None,
        description=data.description,
        address_line1=data.address_line1,
        address_line2=data.address_line2,
        city=data.city,
        district=data.district,
        state=data.state,
        state_code=data.state_code,
        pincode=data.pincode,
        country=data.country,
        contact_name=data.contact_name,
        contact_email=data.contact_email,
        contact_phone=data.contact_phone,
        website=data.website,
        onboarding_completed=True,
        created_by=auth.user.id,
    )
    db.add(org)
    db.flush()
    db.add(
        OrganisationMember(
            organisation_id=org.id, user_id=auth.user.id, role=OrgMemberRole.ORG_ADMIN, status=MemberStatus.ACTIVE
        )
    )
    for cid in category_ids:
        db.add(OrganisationCategory(organisation_id=org.id, category_id=cid))
    log_audit(
        db,
        action="organisation.created",
        entity_type="organisation",
        entity_id=org.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        meta={"name": org.name, "categories": len(category_ids)},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(org)
    return org


def update_organisation(db: Session, auth: AuthContext, data: OrganisationUpdate) -> Organisation:
    org, _member = require_org_admin(db, auth, "org.manage")
    fields = data.model_dump(exclude_unset=True)
    category_ids = fields.pop("category_ids", None)
    if "gstin" in fields:
        _assert_gstin_available(db, fields["gstin"], exclude_org=org.id)
    for key, value in fields.items():
        if value is None and key in {
            "name",
            "org_type",
            "industry",
            "business_size",
            "address_line1",
            "city",
            "state",
            "pincode",
            "contact_name",
            "contact_email",
            "contact_phone",
        }:
            continue
        if key == "state":
            from app.core.validators import normalize_state

            normalized = normalize_state(value)
            if not normalized:
                raise ValidationError("Select a valid Indian state or union territory")
            org.state, org.state_code = normalized
            continue
        setattr(org, key, value)
    if category_ids is not None:
        unique = _validate_category_ids(db, category_ids)
        db.execute(OrganisationCategory.__table__.delete().where(OrganisationCategory.organisation_id == org.id))
        for cid in unique:
            db.add(OrganisationCategory(organisation_id=org.id, category_id=cid))
    log_audit(
        db,
        action="organisation.updated",
        entity_type="organisation",
        entity_id=org.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        meta={"fields": sorted(fields.keys()) + (["category_ids"] if category_ids is not None else [])},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(org)
    return org


# --------------------------------------------------------------------------- organisation members
def invite_member(db: Session, auth: AuthContext, data: InvitationCreate) -> tuple[OrganisationInvitation, str]:
    org, _member = require_org_admin(db, auth, "org.invite")
    existing_user = db.execute(select(User).where(User.email == data.email)).scalar_one_or_none()
    if existing_user:
        already = db.execute(
            select(OrganisationMember).where(
                OrganisationMember.organisation_id == org.id,
                OrganisationMember.user_id == existing_user.id,
                OrganisationMember.status == MemberStatus.ACTIVE,
            )
        ).scalar_one_or_none()
        if already:
            raise ConflictError("This person is already a member of your organisation", code="ALREADY_MEMBER")
    pending = db.execute(
        select(OrganisationInvitation).where(
            OrganisationInvitation.organisation_id == org.id,
            OrganisationInvitation.email == data.email,
            OrganisationInvitation.status == InvitationStatus.PENDING,
        )
    ).scalar_one_or_none()
    if pending and pending.expires_at > utcnow():
        raise ConflictError("A pending invitation already exists for this email", code="INVITATION_EXISTS")
    raw_token = secrets.token_urlsafe(32)
    invitation = OrganisationInvitation(
        organisation_id=org.id,
        email=data.email,
        role=OrgMemberRole(data.role),
        token_hash=hashlib.sha256(raw_token.encode()).hexdigest(),
        status=InvitationStatus.PENDING,
        invited_by=auth.user.id,
        expires_at=utcnow() + timedelta(days=7),
    )
    db.add(invitation)
    db.flush()
    log_audit(
        db,
        action="organisation.invitation_sent",
        entity_type="organisation_invitation",
        entity_id=invitation.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        meta={"email": data.email, "role": data.role},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    settings = get_settings()
    link = f"{settings.frontend_url.rstrip('/')}/invite/{raw_token}"
    send_email(
        data.email,
        f"{auth.user.full_name} invited you to {org.name} on ONVORA",
        f"You have been invited to join {org.name} on ONVORA as {data.role.replace('_', ' ')}.\n\n"
        f"Sign in or create a buyer account with this email, then open:\n{link}\n\nThis invitation expires in 7 days.",
    )
    return invitation, raw_token


def accept_invitation(db: Session, auth: AuthContext, raw_token: str) -> OrganisationMember:
    if auth.user.account_type != AccountType.BUYER:
        raise ForbiddenError("Only buyer accounts can accept organisation invitations")
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
    invitation = db.execute(
        select(OrganisationInvitation).where(OrganisationInvitation.token_hash == token_hash)
    ).scalar_one_or_none()
    if not invitation:
        raise NotFoundError("Invitation not found or has expired")
    if invitation.status != InvitationStatus.PENDING:
        raise ConflictError("This invitation is no longer valid", code="INVITATION_NOT_PENDING")
    if invitation.expires_at <= utcnow():
        invitation.status = InvitationStatus.EXPIRED
        db.commit()
        raise ValidationError(
            "This invitation has expired. Ask your administrator for a new one.", code="INVITATION_EXPIRED"
        )
    if invitation.email.lower() != auth.user.email.lower():
        raise ForbiddenError("This invitation was sent to a different email address", code="INVITATION_EMAIL_MISMATCH")
    existing = get_org_for_user(db, auth.user.id)
    if existing:
        if existing[0].id == invitation.organisation_id:
            invitation.status = InvitationStatus.ACCEPTED
            invitation.accepted_at = utcnow()
            invitation.accepted_by = auth.user.id
            db.commit()
            return existing[1]
        raise ConflictError(
            "Your account already belongs to another organisation and cannot join a second one",
            code="ORG_ALREADY_EXISTS",
        )
    member = OrganisationMember(
        organisation_id=invitation.organisation_id,
        user_id=auth.user.id,
        role=invitation.role,
        status=MemberStatus.ACTIVE,
        invited_by=invitation.invited_by,
    )
    db.add(member)
    invitation.status = InvitationStatus.ACCEPTED
    invitation.accepted_at = utcnow()
    invitation.accepted_by = auth.user.id
    log_audit(
        db,
        action="organisation.invitation_accepted",
        entity_type="organisation_invitation",
        entity_id=invitation.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=invitation.organisation_id,
        meta={"email": invitation.email, "role": invitation.role.value},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    notify_org_admins(
        db,
        invitation.organisation_id,
        type=NotificationType.SYSTEM,
        title="New team member joined",
        body=f"{auth.user.full_name} ({auth.user.email}) joined your organisation.",
        link="/settings",
        entity_type="organisation_member",
        entity_id=member.id,
        exclude_user_id=auth.user.id,
    )
    db.commit()
    db.refresh(member)
    return member


def change_member_role(db: Session, auth: AuthContext, member_id: uuid.UUID, role: str) -> OrganisationMember:
    org, me = require_org_admin(db, auth, "org.invite")
    member = db.get(OrganisationMember, member_id)
    if not member or member.organisation_id != org.id or member.status != MemberStatus.ACTIVE:
        raise NotFoundError("Team member not found")
    if member.user_id == me.user_id:
        raise ValidationError("You cannot change your own role", code="CANNOT_CHANGE_OWN_ROLE")
    member.role = OrgMemberRole(role)
    log_audit(
        db,
        action="organisation.member_role_changed",
        entity_type="organisation_member",
        entity_id=member.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        meta={"user_id": str(member.user_id), "role": role},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    return member


def remove_member(db: Session, auth: AuthContext, member_id: uuid.UUID) -> None:
    org, me = require_org_admin(db, auth, "org.invite")
    member = db.get(OrganisationMember, member_id)
    if not member or member.organisation_id != org.id or member.status != MemberStatus.ACTIVE:
        raise NotFoundError("Team member not found")
    if member.user_id == me.user_id:
        raise ValidationError("You cannot remove yourself from the organisation", code="CANNOT_REMOVE_SELF")
    member.status = MemberStatus.REMOVED
    log_audit(
        db,
        action="organisation.member_removed",
        entity_type="organisation_member",
        entity_id=member.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        organisation_id=org.id,
        meta={"user_id": str(member.user_id)},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()


# --------------------------------------------------------------------------- vendor onboarding & profile
def _vendor_rating_placeholder() -> None:  # pragma: no cover - kept for import clarity
    return None


def create_vendor(db: Session, auth: AuthContext, data: VendorCreate) -> Vendor:
    if auth.user.account_type != AccountType.VENDOR:
        raise ForbiddenError("Only vendor accounts can create a vendor profile")
    if get_vendor_for_user(db, auth.user.id):
        raise ConflictError("Your account already has a vendor profile", code="VENDOR_ALREADY_EXISTS")
    category_ids = _validate_category_ids(db, data.category_ids)
    if len(category_ids) > 12:
        raise ValidationError("Select up to 12 categories")
    primary_id = data.primary_category_id or category_ids[0]
    if primary_id not in category_ids:
        raise ValidationError("Primary category must be one of your selected categories")
    _assert_gstin_available(db, data.gstin)
    vendor = Vendor(
        owner_user_id=auth.user.id,
        legal_name=data.legal_name.strip(),
        display_name=data.display_name.strip(),
        business_type=data.business_type,
        gstin=data.gstin,
        pan_encrypted=encrypt_sensitive(data.pan) if data.pan else None,
        description=data.description,
        years_experience=data.years_experience,
        address_line1=data.address_line1,
        address_line2=data.address_line2,
        city=data.city,
        district=data.district,
        state=data.state,
        state_code=data.state_code,
        pincode=data.pincode,
        country=data.country,
        contact_name=data.contact_name,
        contact_email=data.contact_email,
        contact_phone=data.contact_phone,
        website=data.website,
        delivery_capabilities=data.delivery_capabilities,
        installation_capabilities=data.installation_capabilities,
        warranty_support=data.warranty_support,
        pricing_note=data.pricing_note,
        verification_status=VerificationStatus.NOT_SUBMITTED,
        onboarding_completed=True,
        is_active=True,
    )
    db.add(vendor)
    db.flush()
    db.add(VendorMember(vendor_id=vendor.id, user_id=auth.user.id, role="vendor_admin"))
    for cid in category_ids:
        db.add(VendorCategory(vendor_id=vendor.id, category_id=cid, is_primary=cid == primary_id))
    seen_locations: set[tuple[str, str | None]] = set()
    for loc in data.service_locations:
        key = (loc.state_code or "XX", loc.city)
        if key in seen_locations:
            continue
        seen_locations.add(key)
        db.add(
            VendorServiceLocation(
                vendor_id=vendor.id,
                country=loc.country,
                state=loc.state,
                state_code=loc.state_code or "XX",
                city=loc.city,
            )
        )
    log_audit(
        db,
        action="vendor.created",
        entity_type="vendor",
        entity_id=vendor.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        vendor_id=vendor.id,
        meta={"name": vendor.display_name, "categories": len(category_ids)},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(vendor)
    return vendor


def update_vendor(db: Session, auth: AuthContext, data: VendorUpdate) -> Vendor:
    vendor, _member = require_vendor_admin(db, auth, "vendor.manage")
    fields = data.model_dump(exclude_unset=True)
    category_ids = fields.pop("category_ids", None)
    primary_id = fields.pop("primary_category_id", None)
    service_locations = fields.pop("service_locations", None)
    if "gstin" in fields:
        _assert_gstin_available(db, fields["gstin"], exclude_vendor=vendor.id)
    if category_ids is not None:
        category_ids = _validate_category_ids(db, category_ids)
        if len(category_ids) > 12:
            raise ValidationError("Select up to 12 categories")
        if primary_id is None:
            existing_primary = db.execute(
                select(VendorCategory.category_id).where(
                    VendorCategory.vendor_id == vendor.id, VendorCategory.is_primary.is_(True)
                )
            ).scalar_one_or_none()
            primary_id = existing_primary if existing_primary in category_ids else category_ids[0]
        elif primary_id not in category_ids:
            raise ValidationError("Primary category must be one of your selected categories")
        db.execute(VendorCategory.__table__.delete().where(VendorCategory.vendor_id == vendor.id))
        for cid in category_ids:
            db.add(VendorCategory(vendor_id=vendor.id, category_id=cid, is_primary=cid == primary_id))
    elif primary_id is not None:
        exists = db.execute(
            select(VendorCategory.category_id).where(
                VendorCategory.vendor_id == vendor.id, VendorCategory.category_id == primary_id
            )
        ).scalar_one_or_none()
        if not exists:
            raise ValidationError("Primary category must be one of your selected categories")
        db.execute(
            VendorCategory.__table__.update().where(VendorCategory.vendor_id == vendor.id).values(is_primary=False)
        )
        db.execute(
            VendorCategory.__table__.update()
            .where(VendorCategory.vendor_id == vendor.id, VendorCategory.category_id == primary_id)
            .values(is_primary=True)
        )
    required_fields = {
        "legal_name",
        "display_name",
        "business_type",
        "years_experience",
        "address_line1",
        "city",
        "state",
        "pincode",
        "contact_name",
        "contact_email",
        "contact_phone",
    }
    for key, value in fields.items():
        if value is None and key in required_fields:
            continue
        if key == "state":
            from app.core.validators import normalize_state

            normalized = normalize_state(value)
            if not normalized:
                raise ValidationError("Select a valid Indian state or union territory")
            vendor.state, vendor.state_code = normalized
            continue
        setattr(vendor, key, value)
    if service_locations is not None:
        if not service_locations:
            raise ValidationError("Add at least one serviceable location")
        db.execute(VendorServiceLocation.__table__.delete().where(VendorServiceLocation.vendor_id == vendor.id))
        seen: set[tuple[str, str | None]] = set()
        for loc_data in service_locations:
            loc = ServiceLocationIn.model_validate(loc_data)
            key = (loc.state_code or "XX", loc.city)
            if key in seen:
                continue
            seen.add(key)
            db.add(
                VendorServiceLocation(
                    vendor_id=vendor.id,
                    country=loc.country,
                    state=loc.state,
                    state_code=loc.state_code or "XX",
                    city=loc.city,
                )
            )
    log_audit(
        db,
        action="vendor.updated",
        entity_type="vendor",
        entity_id=vendor.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        vendor_id=vendor.id,
        meta={
            "fields": sorted(fields.keys())
            + (["category_ids"] if category_ids is not None else [])
            + (["service_locations"] if service_locations is not None else [])
        },
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(vendor)
    return vendor


def _assert_vendor_category(db: Session, vendor_id: uuid.UUID, category_id: uuid.UUID) -> None:
    ok = db.execute(
        select(VendorCategory.category_id).where(
            VendorCategory.vendor_id == vendor_id, VendorCategory.category_id == category_id
        )
    ).first()
    if not ok:
        raise ValidationError(
            "Catalogue items must belong to one of your registered categories", code="CATEGORY_NOT_REGISTERED"
        )
    if not db.execute(select(Category.id).where(Category.id == category_id, Category.is_active.is_(True))).first():
        raise ValidationError("Category is not active", code="INVALID_CATEGORY")


def create_catalogue_item(db: Session, auth: AuthContext, data: CatalogueItemIn) -> CatalogueItem:
    vendor, _member = require_vendor_admin(db, auth, "catalogue.manage")
    _assert_vendor_category(db, vendor.id, data.category_id)
    item = CatalogueItem(
        vendor_id=vendor.id,
        kind=data.kind,
        category_id=data.category_id,
        name=data.name.strip(),
        description=data.description,
        unit=data.unit,
        indicative_price=data.indicative_price,
        currency=data.currency,
        specifications=data.specifications,
        is_active=data.is_active,
    )
    db.add(item)
    db.flush()
    log_audit(
        db,
        action="catalogue.item_created",
        entity_type="catalogue_item",
        entity_id=item.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        vendor_id=vendor.id,
        meta={"name": item.name, "category_id": str(item.category_id)},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(item)
    return item


def _get_own_catalogue_item(db: Session, vendor_id: uuid.UUID, item_id: uuid.UUID) -> CatalogueItem:
    item = db.get(CatalogueItem, item_id)
    if not item or item.vendor_id != vendor_id:
        raise NotFoundError("Catalogue item not found")
    return item


def update_catalogue_item(
    db: Session, auth: AuthContext, item_id: uuid.UUID, data: CatalogueItemUpdate
) -> CatalogueItem:
    vendor, _member = require_vendor_admin(db, auth, "catalogue.manage")
    item = _get_own_catalogue_item(db, vendor.id, item_id)
    fields = data.model_dump(exclude_unset=True)
    if "currency" in fields and fields["currency"]:
        fields["currency"] = fields["currency"].upper()
    for key, value in fields.items():
        if key != "description" and key != "unit" and key != "specifications" and value is None:
            continue
        setattr(item, key, value)
    log_audit(
        db,
        action="catalogue.item_updated",
        entity_type="catalogue_item",
        entity_id=item.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        vendor_id=vendor.id,
        meta={"fields": sorted(fields.keys())},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(item)
    return item


def delete_catalogue_item(db: Session, auth: AuthContext, item_id: uuid.UUID) -> None:
    vendor, _member = require_vendor_admin(db, auth, "catalogue.manage")
    item = _get_own_catalogue_item(db, vendor.id, item_id)
    log_audit(
        db,
        action="catalogue.item_deleted",
        entity_type="catalogue_item",
        entity_id=item.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        vendor_id=vendor.id,
        meta={"name": item.name},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.delete(item)
    db.commit()


def refresh_vendor_verification(vendor: Vendor) -> None:
    """Lazy expiry check. Caller commits if changed."""
    if (
        vendor.verification_status == VerificationStatus.VERIFIED
        and vendor.verification_expires_at is not None
        and vendor.verification_expires_at <= utcnow()
    ):
        vendor.verification_status = VerificationStatus.EXPIRED


def submit_verification(
    db: Session,
    auth: AuthContext,
    *,
    document_type: str,
    document_number: str | None,
    notes: str | None,
    upload: ValidatedUpload,
) -> VendorVerification:
    vendor, _member = require_vendor_admin(db, auth, "verification.submit")
    try:
        doc_type = VerificationDocType(document_type)
    except ValueError as exc:
        raise ValidationError("Invalid verification document type") from exc
    doc = store_document(
        db, upload=upload, kind=DocumentKind.VERIFICATION_DOCUMENT, uploaded_by=auth.user.id, vendor_id=vendor.id
    )
    masked = None
    if document_number:
        cleaned = document_number.strip().upper()
        masked = "*" * max(len(cleaned) - 4, 0) + cleaned[-4:] if len(cleaned) > 4 else cleaned
    record = VendorVerification(
        vendor_id=vendor.id,
        submitted_by=auth.user.id,
        document_type=doc_type,
        document_number_masked=masked,
        notes=notes,
        document_id=doc.id,
        status=VerificationStatus.PENDING,
    )
    db.add(record)
    if vendor.verification_status != VerificationStatus.VERIFIED:
        vendor.verification_status = VerificationStatus.PENDING
    db.flush()
    log_audit(
        db,
        action="vendor.verification_submitted",
        entity_type="vendor_verification",
        entity_id=record.id,
        actor_user_id=auth.user.id,
        actor_role=auth.role_label,
        vendor_id=vendor.id,
        meta={"document_type": doc_type.value, "document_id": str(doc.id)},
        ip_address=auth.ip_address,
        user_agent=auth.user_agent,
    )
    db.commit()
    db.refresh(record)
    return record


# --------------------------------------------------------------------------- notifications read helpers
def _decrypt_pan(encrypted: str | None) -> str | None:
    return decrypt_sensitive(encrypted)
