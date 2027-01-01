"""Authorised document links and short-lived signed downloads."""

from __future__ import annotations

import uuid
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, Query
from fastapi.responses import Response
from sqlalchemy import select

from app.api.deps import CurrentAuth, DbSession
from app.core.errors import ForbiddenError, NotFoundError
from app.core.security import verify_file_token
from app.models.files import Document, DocumentBlob
from app.services import files as file_service

router = APIRouter(tags=["documents"])


@router.get("/documents/{document_id}/link")
def get_document_link(document_id: uuid.UUID, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    """Return a short-lived signed URL after verifying the caller may access the document."""
    doc = file_service.authorize_document(db, auth, document_id)
    link = file_service.create_download_link(doc)
    return {
        "document_id": str(doc.id),
        "filename": doc.filename,
        "content_type": doc.content_type,
        "size_bytes": doc.size_bytes,
        **link,
    }


@router.get("/files/{document_id}/download", response_class=Response)
def download_file(
    document_id: uuid.UUID,
    db: DbSession,
    token: str = Query(..., min_length=10),
) -> Response:
    """Download bytes using a signed, expiring token. No session cookie is required."""
    try:
        payload = verify_file_token(token)
    except ValueError as exc:
        raise ForbiddenError(
            "This download link is invalid or has expired. Please request a new link.", code="FILE_LINK_INVALID"
        ) from exc
    if str(payload.get("d")) != str(document_id):
        raise ForbiddenError("This download link does not match the requested file.", code="FILE_LINK_MISMATCH")
    doc = db.get(Document, document_id)
    if not doc:
        raise NotFoundError("Document not found")
    if doc.malware_scan_status.value == "infected":
        raise ForbiddenError("This file was blocked by malware screening.", code="FILE_BLOCKED")
    if int(payload.get("n", -1)) != int(doc.link_nonce):
        raise ForbiddenError(
            "This download link has been superseded. Please request a new link.", code="FILE_LINK_REVOKED"
        )
    blob = db.execute(select(DocumentBlob).where(DocumentBlob.document_id == doc.id)).scalar_one_or_none()
    if not blob:
        raise NotFoundError("Document content not found")
    safe_name = quote(doc.filename)
    headers = {
        "Content-Disposition": f"attachment; filename*=UTF-8''{safe_name}",
        "Cache-Control": "no-store, private",
        "Pragma": "no-cache",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
    }
    return Response(content=blob.data, media_type=doc.content_type, headers=headers)
