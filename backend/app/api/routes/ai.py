"""AI-assisted endpoints with deterministic fallback.

Every AI endpoint stores an ``AIAgentSession`` for traceability. AI is decision
support only: nothing is published, sent or awarded automatically.
"""

from __future__ import annotations

import hashlib
from typing import Any

from fastapi import APIRouter, Request

from app.api.deps import CurrentAuth, DbSession, enforce_rate_limit
from app.core.config import get_settings
from app.core.errors import ForbiddenError
from app.models.core import Organisation
from app.models.enums import AIAgent, AIStatus
from app.models.request import ProcurementRequest
from app.models.vendor import Vendor
from app.schemas.procurement import NegotiationDraftIn, RequirementExtractIn
from app.services import ai as ai_service
from app.services import quotations as quotation_service
from app.services.access import require_org

router = APIRouter(prefix="/ai", tags=["ai"])


@router.get("/status")
def ai_status() -> dict[str, Any]:
    settings = get_settings()
    if settings.ai_enabled:
        return {
            "mode": "llm",
            "provider": settings.ai_provider,
            "model": settings.ai_model,
            "llm_enabled": True,
            "notice": "AI assistance is enabled. Outputs are validated and always require human review.",
        }
    return {
        "mode": "rules",
        "provider": "rules",
        "model": "onvora-deterministic-v1",
        "llm_enabled": False,
        "notice": (
            "Deterministic ONVORA rules engine active. It extracts only what you wrote — "
            "no external AI provider is configured."
        ),
    }


@router.post("/requirements/extract")
def extract_requirement(
    data: RequirementExtractIn, request: Request, auth: CurrentAuth, db: DbSession
) -> dict[str, Any]:
    org, _member = require_org(db, auth, "request.create")
    enforce_rate_limit(request, "ai.extract", limit=20, window_seconds=300, subject=str(auth.user.id))
    result = ai_service.extract_requirement(
        db,
        text=data.text,
        category_hint=data.category_hint,
        user_id=auth.user.id,
        organisation_id=org.id,
    )
    db.commit()
    return result


@router.post("/negotiation/draft")
def draft_negotiation(data: NegotiationDraftIn, request: Request, auth: CurrentAuth, db: DbSession) -> dict[str, Any]:
    quote, party = quotation_service.get_quote_or_404(db, auth, data.quotation_id)
    if data.party != party:
        raise ForbiddenError("You can only draft messages on behalf of your own organisation", code="AI_PARTY_MISMATCH")
    enforce_rate_limit(request, "ai.draft", limit=30, window_seconds=300, subject=str(auth.user.id))
    req = db.get(ProcurementRequest, quote.request_id)
    vendor = db.get(Vendor, quote.vendor_id)
    org = db.get(Organisation, req.organisation_id) if req else None
    if not req or not vendor or not org:
        from app.core.errors import NotFoundError

        raise NotFoundError("Quotation context not found")
    result = ai_service.draft_negotiation_message(
        party=party,
        intent=data.intent,
        notes=data.notes,
        request_title=req.title,
        reference_code=req.reference_code,
        quote_total=float(quote.total_amount),
        quote_version=quote.version_number,
        vendor_name=vendor.display_name,
        organisation_name=org.name,
    )
    input_hash = hashlib.sha256(f"{quote.id}|{party}|{data.intent}|{data.notes or ''}".encode()).hexdigest()
    session = ai_service.record_ai_session(
        db,
        agent=AIAgent.NEGOTIATION_ASSISTANT,
        user_id=auth.user.id,
        organisation_id=org.id if party == "buyer" else None,
        vendor_id=vendor.id if party == "vendor" else None,
        provider=str(result.get("provider", "rules")),
        model=str(result.get("model", "onvora-draft-v1")),
        input_hash=input_hash,
        output={"draft": result["draft"], "intent": data.intent},
        status=AIStatus.FALLBACK if result.get("fallback") else AIStatus.SUCCESS,
    )
    db.commit()
    result["session_id"] = str(session.id)
    result["quotation_id"] = str(quote.id)
    return result
