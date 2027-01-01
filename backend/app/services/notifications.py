"""In-app notifications (with optional email delivery when SMTP is configured)."""

from __future__ import annotations

import logging
import smtplib
import uuid
from email.message import EmailMessage

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.comms import Notification
from app.models.core import OrganisationMember, User
from app.models.enums import MemberStatus, NotificationType
from app.models.vendor import VendorMember

logger = logging.getLogger("onvora.notifications")


def notify(
    db: Session,
    *,
    user_id: uuid.UUID,
    type: NotificationType,
    title: str,
    body: str,
    link: str | None = None,
    entity_type: str | None = None,
    entity_id: str | uuid.UUID | None = None,
    organisation_id: uuid.UUID | None = None,
    vendor_id: uuid.UUID | None = None,
) -> Notification:
    row = Notification(
        user_id=user_id,
        type=type,
        title=title[:200],
        body=body,
        link=link,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id else None,
        organisation_id=organisation_id,
        vendor_id=vendor_id,
    )
    db.add(row)
    return row


def org_admin_ids(db: Session, organisation_id: uuid.UUID) -> list[uuid.UUID]:
    return list(
        db.execute(
            select(OrganisationMember.user_id).where(
                OrganisationMember.organisation_id == organisation_id,
                OrganisationMember.role == "org_admin",
                OrganisationMember.status == MemberStatus.ACTIVE,
            )
        ).scalars()
    )


def org_member_ids(db: Session, organisation_id: uuid.UUID) -> list[uuid.UUID]:
    return list(
        db.execute(
            select(OrganisationMember.user_id).where(
                OrganisationMember.organisation_id == organisation_id,
                OrganisationMember.status == MemberStatus.ACTIVE,
            )
        ).scalars()
    )


def vendor_member_ids(db: Session, vendor_id: uuid.UUID) -> list[uuid.UUID]:
    return list(db.execute(select(VendorMember.user_id).where(VendorMember.vendor_id == vendor_id)).scalars())


def notify_org_admins(
    db: Session,
    organisation_id: uuid.UUID,
    *,
    type: NotificationType,
    title: str,
    body: str,
    link: str | None = None,
    entity_type: str | None = None,
    entity_id: str | uuid.UUID | None = None,
    exclude_user_id: uuid.UUID | None = None,
) -> int:
    count = 0
    for user_id in org_admin_ids(db, organisation_id):
        if exclude_user_id and user_id == exclude_user_id:
            continue
        notify(
            db,
            user_id=user_id,
            type=type,
            title=title,
            body=body,
            link=link,
            entity_type=entity_type,
            entity_id=entity_id,
            organisation_id=organisation_id,
        )
        count += 1
    return count


def notify_vendor_members(
    db: Session,
    vendor_id: uuid.UUID,
    *,
    type: NotificationType,
    title: str,
    body: str,
    link: str | None = None,
    entity_type: str | None = None,
    entity_id: str | uuid.UUID | None = None,
    exclude_user_id: uuid.UUID | None = None,
) -> int:
    count = 0
    for user_id in vendor_member_ids(db, vendor_id):
        if exclude_user_id and user_id == exclude_user_id:
            continue
        notify(
            db,
            user_id=user_id,
            type=type,
            title=title,
            body=body,
            link=link,
            entity_type=entity_type,
            entity_id=entity_id,
            vendor_id=vendor_id,
        )
        count += 1
    return count


def send_email(to_email: str, subject: str, body: str) -> bool:
    """Best-effort email delivery (SMTP or Resend). Noop when unconfigured; never raises.

    Returns True when the message was handed to a configured provider.
    """
    settings = get_settings()
    if settings.email_backend == "noop":
        logger.info("email.noop to=%s subject=%s", to_email, subject)
        return False
    try:
        if settings.email_backend == "resend":
            if not settings.resend_api_key:
                logger.info("email.noop to=%s subject=%s (resend key missing)", to_email, subject)
                return False
            import httpx

            response = httpx.post(
                "https://api.resend.com/emails",
                headers={"Authorization": f"Bearer {settings.resend_api_key}"},
                json={"from": settings.email_from, "to": [to_email], "subject": subject, "text": body},
                timeout=10.0,
            )
            response.raise_for_status()
            return True
        if settings.email_backend == "smtp":
            if not settings.smtp_host:
                logger.info("email.noop to=%s subject=%s (smtp host missing)", to_email, subject)
                return False
            msg = EmailMessage()
            msg["From"] = settings.email_from
            msg["To"] = to_email
            msg["Subject"] = subject
            msg.set_content(body)
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as smtp:
                smtp.starttls()
                if settings.smtp_username and settings.smtp_password:
                    smtp.login(settings.smtp_username, settings.smtp_password)
                smtp.send_message(msg)
            return True
    except Exception:  # pragma: no cover - depends on external provider
        logger.exception("email.send_failed to=%s", to_email)
    return False


def user_email(db: Session, user_id: uuid.UUID) -> str | None:
    return db.execute(select(User.email).where(User.id == user_id)).scalar_one_or_none()
