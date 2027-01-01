"""AI agents with deterministic fallbacks and schema-validated structured output.

Nothing here depends on an LLM being configured. When ``AI_PROVIDER`` is set to
``openai``/``openai_compatible`` and a key is present, the LLM output is parsed
strictly and cross-checked against the source text; any schema violation,
timeout or unsupported claim falls back to the deterministic engine and the
attempt is recorded in ``ai_agent_sessions``.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import time
import uuid
from datetime import UTC, date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Literal

import httpx
from pydantic import BaseModel, ConfigDict, Field
from pydantic import ValidationError as PydanticValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.data.categories import STATES_BY_CITY
from app.models.comms import AIAgentSession
from app.models.enums import AIAgent, AIStatus, BudgetVisibility
from app.models.quotation import Quotation, QuotationItem
from app.models.request import ProcurementRequest, RequestSpecification
from app.services import ai_rules
from app.services.taxonomy import taxonomy_items

logger = logging.getLogger("onvora.ai")

PROMPT_VERSION = "v1"
ALLOWED_SPEC_STATUSES = {"complies", "partial", "does_not_comply", "not_applicable"}


# --------------------------------------------------------------------------- LLM transport
def _extract_json_object(content: str) -> Any:
    text = content.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", text, re.DOTALL)
        if not match:
            raise
        return json.loads(match.group(0))


def _call_llm(system: str, user: str) -> tuple[Any, int]:
    """Call an OpenAI-compatible chat completions endpoint, returning (parsed_json, latency_ms)."""
    settings = get_settings()
    started = time.perf_counter()
    response = httpx.post(
        f"{settings.ai_base_url.rstrip('/')}/chat/completions",
        headers={
            "Authorization": f"Bearer {settings.ai_api_key}",
            "Content-Type": "application/json",
        },
        json={
            "model": settings.ai_model,
            "temperature": 0.1,
            "max_tokens": settings.ai_max_output_tokens,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
        },
        timeout=settings.ai_timeout_seconds,
    )
    latency_ms = int((time.perf_counter() - started) * 1000)
    response.raise_for_status()
    body = response.json()
    content = body["choices"][0]["message"]["content"]
    return _extract_json_object(content), latency_ms


# --------------------------------------------------------------------------- structured schemas
class LLMSpec(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str = Field(min_length=1, max_length=140)
    value: str | None = Field(default=None, max_length=2000)


class LLMExtraction(BaseModel):
    model_config = ConfigDict(extra="ignore")

    title: str = Field(min_length=3, max_length=140)
    category_slug: str | None = None
    procurement_kind: Literal["product", "service"] = "product"
    quantity: float | None = Field(default=None, gt=0, le=1_000_000_000)
    unit: str | None = Field(default=None, max_length=30)
    delivery_city: str | None = Field(default=None, max_length=100)
    delivery_days: int | None = Field(default=None, ge=1, le=3650)
    budget_min: float | None = Field(default=None, ge=0, le=10_000_000_000)
    budget_max: float | None = Field(default=None, ge=0, le=10_000_000_000)
    specifications: list[LLMSpec] = Field(default_factory=list, max_length=20)
    clarifying_questions: list[str] = Field(default_factory=list, max_length=5)
    assumptions: list[str] = Field(default_factory=list, max_length=6)
    urgency: Literal["standard", "urgent"] = "standard"
    recurring: bool = False
    confidence: float = Field(default=0.5, ge=0, le=1)


class LLMAnalysis(BaseModel):
    model_config = ConfigDict(extra="ignore")
    summary: str = Field(min_length=20, max_length=1400)


class LLMDraft(BaseModel):
    model_config = ConfigDict(extra="ignore")
    message: str = Field(min_length=10, max_length=1500)


# --------------------------------------------------------------------------- evidence helpers
def _tokens(text: str | None) -> set[str]:
    return {t for t in re.findall(r"[a-z0-9]+", (text or "").lower()) if len(t) > 1}


def _number_in_text(value: float | int, text: str) -> bool:
    cleaned = text.replace(",", "")
    if float(value).is_integer():
        return re.search(rf"(?<![\d.]){int(value)}(?![\d.])", cleaned) is not None
    return str(value) in cleaned


def _value_supported(value: str, text: str) -> bool:
    needle = value.strip().lower()
    if not needle:
        return False
    lowered = text.lower()
    if needle in lowered:
        return True
    value_tokens = _tokens(needle)
    if not value_tokens:
        return False
    lowered_tokens = _tokens(lowered)
    return len(value_tokens & lowered_tokens) / len(value_tokens) >= 0.6


def _template_label(category: dict[str, Any] | None, name: str) -> tuple[str, str | None, str]:
    """Map an LLM spec name onto a category template entry when possible."""
    if not category:
        return name.strip()[:140], None, "ai_extracted"
    norm = " ".join(re.findall(r"[a-z0-9]+", name.lower()))
    for item in category.get("spec_template") or []:
        label = item.get("label", "")
        label_norm = " ".join(re.findall(r"[a-z0-9]+", label.lower()))
        key_norm = item.get("key", "").replace("_", " ")
        if (
            norm
            and (norm == label_norm or norm == key_norm or norm in label_norm or label_norm in norm)
            and len(norm) > 2
        ):
            return label, item.get("key"), "ai_extracted"
    return name.strip()[:140], None, "ai_suggested"


def _compute_missing(
    *,
    category: dict[str, Any] | None,
    quantity: float | None,
    unit_explicit: bool,
    location: dict[str, Any] | None,
    delivery_days: int | None,
    budget_present: bool,
    specs: list[dict[str, Any]],
    category_specs_present: bool,
) -> tuple[list[dict[str, Any]], list[str]]:
    missing: list[dict[str, Any]] = []
    questions: list[str] = []

    def add(field: str, label: str, question: str, importance: str = "required") -> None:
        missing.append({"field": field, "label": label, "question": question, "importance": importance})
        questions.append(question)

    if not category:
        add("category", "Category", "Which product or service category best fits your requirement?")
    if quantity is None:
        add("quantity", "Quantity", "How many units or how much quantity do you need?")
    if not location or not location.get("city"):
        add("location", "Delivery / service location", "Which city and state should the delivery be made to?")
    if delivery_days is None:
        add(
            "timeline",
            "Required delivery / completion date",
            "By when do you need delivery or completion? (e.g. within 15 days or a specific date)",
            "recommended",
        )
    if not budget_present:
        add(
            "budget",
            "Budget range",
            "Do you have a budget range in mind? (optional, but helps vendors propose suitable options)",
            "optional",
        )
    if quantity is not None and not unit_explicit and category and not category_specs_present:
        add(
            "unit",
            "Unit of measure",
            f"What unit of measure should the quantity use (for example {category.get('default_unit') or 'units'})?",
            "recommended",
        )
    if category:
        have_keys = {s.get("key") for s in specs if s.get("key")}
        have_labels = {s["name"].strip().lower() for s in specs if s.get("name")}
        for item in category.get("spec_template") or []:
            if (
                item.get("required")
                and item.get("key") not in have_keys
                and item.get("label", "").lower() not in have_labels
            ):
                hint = item.get("hint") or ""
                add(
                    f"spec:{item['key']}",
                    item["label"],
                    f"What {item['label'].lower()} do you require? {hint}".strip(),
                )
    return missing, questions


def _merge_specs(
    *,
    text: str,
    category: dict[str, Any] | None,
    rules_specs: list[dict[str, Any]],
    llm_specs: list[LLMSpec] | None,
) -> tuple[list[dict[str, Any]], list[str]]:
    merged: list[dict[str, Any]] = []
    seen_keys: set[str] = set()
    seen_names: set[str] = set()
    rejected: list[str] = []
    for spec in rules_specs:
        merged.append(spec)
        if spec.get("key"):
            seen_keys.add(spec["key"])
        seen_names.add(spec["name"].strip().lower())
    for item in llm_specs or []:
        raw_value = (item.value or "").strip()
        if not raw_value or not _value_supported(raw_value, text):
            rejected.append(item.name)
            continue
        if not _value_supported(item.name, text) and not _tokens(item.name) & _tokens(raw_value):
            # name may be generic ("Material") which is fine; only reject clearly invented labels
            if len(_tokens(item.name)) > 0 and not (_tokens(item.name) & _tokens(text)):
                # Allow standard spec names like "Warranty" that appear in the template
                label, key, _ = _template_label(category, item.name)
                if key is None:
                    rejected.append(item.name)
                    continue
        label, key, source = _template_label(category, item.name)
        if (key and key in seen_keys) or label.lower() in seen_names:
            continue
        if len(merged) >= 20:
            break
        merged.append(
            {
                "key": key or re.sub(r"[^a-z0-9]+", "_", label.lower()).strip("_")[:40],
                "name": label,
                "value": raw_value[:2000],
                "suggested": False,
                "source": source,
            }
        )
        if key:
            seen_keys.add(key)
        seen_names.add(label.lower())
    return merged, rejected


def _suggestions(category: dict[str, Any] | None, specs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if not category:
        return []
    have_keys = {s.get("key") for s in specs if s.get("key")}
    have_labels = {s["name"].strip().lower() for s in specs}
    out: list[dict[str, Any]] = []
    for item in category.get("spec_template") or []:
        if item.get("key") in have_keys or item.get("label", "").lower() in have_labels:
            continue
        out.append(
            {
                "key": item.get("key"),
                "name": item.get("label"),
                "type": item.get("type", "text"),
                "options": item.get("options", []),
                "importance": item.get("importance", "optional"),
                "required": bool(item.get("required", False)),
                "hint": item.get("hint"),
                "suggested": True,
            }
        )
    return out


def _confidence(
    *,
    category: dict[str, Any] | None,
    cat_confidence: float,
    quantity: float | None,
    unit: str | None,
    unit_explicit: bool,
    location: dict[str, Any] | None,
    delivery_days: int | None,
    specs: list[dict[str, Any]],
    budget_present: bool,
) -> float:
    confidence = 0.25
    if category:
        confidence += 0.18 * cat_confidence / 0.95 + 0.07
    if quantity is not None:
        confidence += 0.15
    if location and location.get("city"):
        confidence += 0.12
    if delivery_days is not None:
        confidence += 0.1
    if unit and quantity is not None and unit_explicit:
        confidence += 0.05
    if specs:
        confidence += min(0.1, 0.03 * len(specs))
    if budget_present:
        confidence += 0.05
    return round(min(0.95, confidence), 2)


def _finalize_result(
    *,
    text: str,
    taxonomy: list[dict[str, Any]],
    base: dict[str, Any],
    category: dict[str, Any] | None,
    cat_confidence: float,
    quantity: float | None,
    unit: str | None,
    unit_explicit: bool,
    location: dict[str, Any] | None,
    delivery_days: int | None,
    required_by_date: str | None,
    budget_min: float | None,
    budget_max: float | None,
    budget_raw: bool,
    specs: list[dict[str, Any]],
    extra_questions: list[str],
    extra_flags: list[dict[str, str]],
    extra_assumptions: list[str],
    confidence_override: float | None,
    method: str,
    model: str,
) -> dict[str, Any]:
    suggestions = _suggestions(category, specs)
    missing, questions = _compute_missing(
        category=category,
        quantity=quantity,
        unit_explicit=unit_explicit,
        location=location,
        delivery_days=delivery_days,
        budget_present=bool(budget_raw),
        specs=specs,
        category_specs_present=False,
    )
    # Append optional questions and dedupe while keeping order.
    existing_q = {q.strip().lower() for q in questions}
    for q in extra_questions:
        cleaned = " ".join(str(q).split())[:240]
        if cleaned and cleaned.lower() not in existing_q:
            questions.append(cleaned)
            existing_q.add(cleaned.lower())
    questions = questions[:6]

    flags = list(base.get("flags") or []) + extra_flags
    seen_flags: set[tuple[str, str]] = set()
    unique_flags = []
    for flag in flags:
        key = (flag.get("type", ""), flag.get("message", ""))
        if key not in seen_flags:
            seen_flags.add(key)
            unique_flags.append(flag)

    assumptions = list(base.get("assumptions") or [])
    for item in extra_assumptions:
        cleaned = " ".join(str(item).split())[:300]
        if cleaned and cleaned not in assumptions and len(assumptions) < 8:
            assumptions.append(cleaned)

    procurement_kind = category["procurement_kind"] if category else base["procurement_kind"]
    request_type = (
        "rfp"
        if procurement_kind == "service" or re.search(r"\b(proposal|proposals|rfp|contract|turnkey)\b", text.lower())
        else "rfq"
    )
    confidence = confidence_override
    if confidence is None:
        confidence = _confidence(
            category=category,
            cat_confidence=cat_confidence,
            quantity=quantity,
            unit=unit,
            unit_explicit=unit_explicit,
            location=location,
            delivery_days=delivery_days,
            specs=specs,
            budget_present=bool(budget_raw),
        )
    return {
        "schema_version": ai_rules.SCHEMA_VERSION,
        "extraction_method": method,
        "model": model,
        "original_text": text.strip(),
        "title": base["title"],
        "request_type": request_type,
        "procurement_kind": procurement_kind,
        "category_id": category["id"] if category else None,
        "category_slug": category["slug"] if category else None,
        "category_name": category["name"] if category else None,
        "category_alternatives": [
            alt
            for alt in (base.get("category_alternatives") or [])
            if not category or alt.get("slug") != category.get("slug")
        ][:3],
        "quantity": quantity,
        "unit": unit,
        "delivery_location": location or {"city": None, "state": None, "state_code": None},
        "delivery_days": delivery_days if delivery_days and delivery_days > 0 else None,
        "required_by_date": required_by_date if delivery_days and delivery_days > 0 else None,
        "budget_min": budget_min,
        "budget_max": budget_max,
        "budget_currency": "INR",
        "budget_visibility": "range" if budget_raw else "hidden",
        "specifications": specs,
        "suggested_specifications": suggestions,
        "missing_details": missing,
        "clarifying_questions": questions,
        "flags": unique_flags,
        "assumptions": assumptions,
        "urgency": base["urgency"],
        "recurring": base["recurring"],
        "confidence": confidence,
        "confidence_label": "high" if confidence >= 0.75 else "medium" if confidence >= 0.5 else "low",
        "budget_estimate": None,
        "budget_estimate_note": (
            "No attributable market price source is connected. ONVORA does not estimate budgets or invent "
            "supplier prices; only a budget stated by the buyer is shown."
        ),
        "disclaimer": "AI-generated interpretation. Review and confirm every field before publishing.",
    }


# --------------------------------------------------------------------------- requirement intelligence
def extract_requirement(
    db: Session,
    *,
    text: str,
    category_hint: str | None,
    user_id: uuid.UUID | None,
    organisation_id: uuid.UUID | None,
    today: date | None = None,
) -> dict[str, Any]:
    settings = get_settings()
    taxonomy = taxonomy_items(db)
    base = ai_rules.extract_requirement_rules(text, taxonomy, category_hint=category_hint, today=today)
    input_hash = hashlib.sha256(f"{text.strip()}|{category_hint or ''}".encode()).hexdigest()

    by_slug = {item["slug"]: item for item in taxonomy}
    rules_category = by_slug.get(base["category_slug"]) if base["category_slug"] else None
    # Recover the rules category confidence proxy from alternatives (not stored); derive from base confidence.
    rules_cat_confidence = 0.7

    rules_qty = base.get("quantity")
    rules_unit = base.get("unit")
    rule_unit_explicit = bool(ai_rules._UNIT_PATTERN.search(text.lower())) if rules_qty is not None else False
    rules_location = base["delivery_location"] if base["delivery_location"].get("city") else None
    rules_days = base.get("delivery_days")
    rules_budget_present = base.get("budget_visibility") != "hidden" and (
        base.get("budget_min") is not None or base.get("budget_max") is not None
    )

    result: dict[str, Any]
    provider = "rules"
    model = ai_rules.MODEL
    status = AIStatus.SUCCESS
    error_code: str | None = None
    schema_valid = True
    latency_ms = 0

    if settings.ai_enabled:
        slugs = ", ".join(f"{c['slug']} ({c['procurement_kind']})" for c in taxonomy)
        system = (
            "You are ONVORA Requirement Intelligence. Extract ONLY facts stated by the buyer into strict JSON. "
            "Never invent budgets, prices, quantities, dates or specifications. If a value is not stated, use null. "
            "Return JSON with keys: title, category_slug, procurement_kind ('product'|'service'), quantity, unit, "
            "delivery_city, delivery_days, budget_min, budget_max, specifications (array of {name, value}), "
            "clarifying_questions (max 5), assumptions (max 6), urgency ('standard'|'urgent'), recurring (bool), "
            f"confidence (0-1). category_slug MUST be one of: {slugs} or null."
        )
        user = f"Buyer brief:\n{text.strip()[: settings.ai_max_input_chars]}"
        if category_hint:
            user += f"\nSuggested category hint: {category_hint}"
        try:
            raw, latency_ms = _call_llm(system, user)
            parsed = LLMExtraction.model_validate(raw)
            llm_category = by_slug.get(parsed.category_slug) if parsed.category_slug else None
            if parsed.category_slug and llm_category is None:
                raise PydanticValidationError.from_exception_data(
                    "LLMExtraction",
                    [
                        {
                            "type": "value_error",
                            "loc": ("category_slug",),
                            "input": parsed.category_slug,
                            "ctx": {"error": "unknown category slug"},
                        }
                    ],
                )
            extra_questions = list(parsed.clarifying_questions)
            extra_flags: list[dict[str, str]] = []
            extra_assumptions = list(parsed.assumptions)

            category = llm_category or rules_category
            if llm_category and rules_category and llm_category["slug"] != rules_category["slug"]:
                extra_assumptions.append(
                    f"Interpretation selected category '{llm_category['name']}' (rules engine leaned towards "
                    f"'{rules_category['name']}'); confirm the category."
                )

            # Quantity: accept the LLM value only when it is literally evidenced in the text.
            quantity = rules_qty
            if parsed.quantity is not None and rules_qty is None and _number_in_text(parsed.quantity, text):
                quantity = int(parsed.quantity) if float(parsed.quantity).is_integer() else parsed.quantity
            elif parsed.quantity is not None and rules_qty is not None and not _number_in_text(parsed.quantity, text):
                extra_flags.append(
                    {
                        "type": "ai_value_rejected",
                        "severity": "info",
                        "message": "An AI-proposed quantity had no evidence in your text and was discarded.",
                    }
                )

            unit = rules_unit
            unit_explicit = rule_unit_explicit
            if parsed.unit and (rules_qty is None or not rule_unit_explicit):
                candidate_unit = parsed.unit.strip().lower()[:30]
                if candidate_unit and _value_supported(candidate_unit, text):
                    unit = candidate_unit
                    unit_explicit = True

            location = rules_location
            if location is None and parsed.delivery_city:
                key = parsed.delivery_city.strip().lower()
                if key in STATES_BY_CITY and re.search(r"\b" + re.escape(key) + r"\b", text.lower()):
                    state, code = STATES_BY_CITY[key]
                    location = {"city": key.title(), "state": state, "state_code": code}

            # Budgets and deadlines always come from the deterministic parser (never an LLM guess).
            if (parsed.budget_min is not None or parsed.budget_max is not None) and not rules_budget_present:
                extra_assumptions.append(
                    "A budget suggested by the AI without an explicit statement from the buyer was ignored."
                )
            delivery_days = rules_days
            required_by = base.get("required_by_date")

            rules_specs = base.get("specifications") or []
            if category is None or (rules_category and category["slug"] == rules_category["slug"]):
                specs, rejected = _merge_specs(
                    text=text, category=category, rules_specs=rules_specs, llm_specs=parsed.specifications
                )
            else:
                fresh_extracted, _ = ai_rules._extract_specs(text, category.get("spec_template") or [])
                specs, rejected = _merge_specs(
                    text=text, category=category, rules_specs=fresh_extracted, llm_specs=parsed.specifications
                )
            if rejected:
                extra_flags.append(
                    {
                        "type": "ai_specs_rejected",
                        "severity": "info",
                        "message": "Some AI-proposed specifications were not supported by your text and were discarded.",
                    }
                )

            result = _finalize_result(
                text=text,
                taxonomy=taxonomy,
                base=base,
                category=category,
                cat_confidence=0.8 if category else 0.0,
                quantity=quantity,
                unit=unit,
                unit_explicit=unit_explicit,
                location=location,
                delivery_days=delivery_days,
                required_by_date=required_by,
                budget_min=base.get("budget_min"),
                budget_max=base.get("budget_max"),
                budget_raw=bool(rules_budget_present),
                specs=specs,
                extra_questions=extra_questions,
                extra_flags=extra_flags,
                extra_assumptions=extra_assumptions,
                confidence_override=None,
                method="llm",
                model=settings.ai_model,
            )
            if not result["title"] or len(parsed.title.strip()) >= 3:
                result["title"] = " ".join(parsed.title.split())[:120]
            provider = settings.ai_provider
            model = settings.ai_model
        except (
            httpx.HTTPError,
            KeyError,
            IndexError,
            ValueError,
            json.JSONDecodeError,
            PydanticValidationError,
        ) as exc:
            logger.warning("ai.requirement_extraction_fallback error=%s", type(exc).__name__)
            status = AIStatus.FALLBACK
            schema_valid = not isinstance(exc, (PydanticValidationError, json.JSONDecodeError, KeyError, IndexError))
            error_code = (
                "AI_SCHEMA_INVALID"
                if isinstance(exc, (PydanticValidationError, json.JSONDecodeError))
                else "AI_PROVIDER_ERROR"
            )
            result = _finalize_result(
                text=text,
                taxonomy=taxonomy,
                base=base,
                category=rules_category,
                cat_confidence=rules_cat_confidence,
                quantity=rules_qty,
                unit=rules_unit,
                unit_explicit=rule_unit_explicit,
                location=rules_location,
                delivery_days=rules_days,
                required_by_date=base.get("required_by_date"),
                budget_min=base.get("budget_min"),
                budget_max=base.get("budget_max"),
                budget_raw=bool(rules_budget_present),
                specs=list(base.get("specifications") or []),
                extra_questions=[],
                extra_flags=[],
                extra_assumptions=[],
                confidence_override=base.get("confidence"),
                method="rules",
                model=ai_rules.MODEL,
            )
            result["fallback_notice"] = (
                "AI provider was unavailable or returned invalid output; deterministic extraction was used."
            )
    else:
        result = _finalize_result(
            text=text,
            taxonomy=taxonomy,
            base=base,
            category=rules_category,
            cat_confidence=rules_cat_confidence,
            quantity=rules_qty,
            unit=rules_unit,
            unit_explicit=rule_unit_explicit,
            location=rules_location,
            delivery_days=rules_days,
            required_by_date=base.get("required_by_date"),
            budget_min=base.get("budget_min"),
            budget_max=base.get("budget_max"),
            budget_raw=bool(rules_budget_present),
            specs=list(base.get("specifications") or []),
            extra_questions=[],
            extra_flags=[],
            extra_assumptions=[],
            confidence_override=None,
            method="rules",
            model=ai_rules.MODEL,
        )

    session = AIAgentSession(
        agent=AIAgent.REQUIREMENT_INTELLIGENCE,
        user_id=user_id,
        organisation_id=organisation_id,
        provider=provider if settings.ai_enabled else "rules",
        model=model,
        prompt_version=PROMPT_VERSION,
        input_hash=input_hash,
        output=result,
        schema_valid=schema_valid,
        latency_ms=latency_ms,
        status=status,
        error_code=error_code,
    )
    db.add(session)
    db.flush()
    result["session_id"] = str(session.id)
    result["ai_provider"] = session.provider
    result["ai_model"] = model
    result["ai_status"] = status.value
    result["fallback"] = status == AIStatus.FALLBACK
    return result


# --------------------------------------------------------------------------- quotation analysis
def _dec(value: Any) -> Decimal:
    return Decimal(str(value or 0))


def _money_float(value: Decimal) -> float:
    return float(value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def build_quotation_comparison(
    db: Session,
    request: ProcurementRequest,
    quotes: list[Quotation],
    specs: list[RequestSpecification],
) -> dict[str, Any]:
    """Objective, deterministic comparison. No invented market prices or ratings."""
    today = datetime.now(UTC).date()
    qty = _dec(request.quantity)
    spec_names = [s.name for s in specs]
    entries: list[dict[str, Any]] = []
    for quote in quotes:
        items = list(
            db.execute(
                select(QuotationItem)
                .where(QuotationItem.quotation_id == quote.id)
                .order_by(QuotationItem.display_order.asc())
            ).scalars()
        )
        compliance_list = quote.spec_compliance or []
        statuses = [c.get("status") for c in compliance_list if isinstance(c, dict)]
        complies = statuses.count("complies")
        partial = statuses.count("partial")
        does_not = statuses.count("does_not_comply")
        na = statuses.count("not_applicable")
        applicable_total = max(len(spec_names), complies + partial + does_not)
        coverage = round(((complies + 0.5 * partial) / applicable_total) * 100.0, 1) if applicable_total else None
        missing_specs = []
        reported = {str(c.get("specification", "")).strip().lower() for c in compliance_list if isinstance(c, dict)}
        for name in spec_names:
            if name.strip().lower() not in reported:
                missing_specs.append(name)
        total = _dec(quote.total_amount)
        effective_unit = total / qty if qty > 0 else None
        completeness_fields = {
            "line_items": bool(items),
            "delivery_days": quote.delivery_days is not None,
            "validity": bool(quote.validity_until),
            "payment_terms": bool(quote.payment_terms),
            "warranty": bool(quote.warranty_terms or quote.warranty_months is not None),
            "technical_proposal": bool(quote.technical_proposal),
            "spec_compliance": bool(compliance_list),
            "tax_rate": quote.tax_rate is not None,
        }
        completeness = round(sum(1 for v in completeness_fields.values() if v) / len(completeness_fields) * 100.0, 0)
        flags: list[dict[str, str]] = []
        validity = quote.validity_until
        if validity and validity < today:
            flags.append(
                {"type": "expired_validity", "severity": "warning", "message": "Quotation validity date has passed."}
            )
        elif validity and (validity - today).days <= 7:
            flags.append(
                {
                    "type": "validity_expiring",
                    "severity": "warning",
                    "message": f"Validity ends in {(validity - today).days} day(s).",
                }
            )
        if spec_names and not compliance_list:
            flags.append(
                {
                    "type": "no_compliance_statement",
                    "severity": "info",
                    "message": "Vendor did not report specification compliance.",
                }
            )
        if does_not > 0:
            flags.append(
                {
                    "type": "non_compliant_specs",
                    "severity": "warning",
                    "message": f"{does_not} specification(s) marked does-not-comply.",
                }
            )
        if missing_specs:
            flags.append(
                {
                    "type": "missing_compliance_specs",
                    "severity": "info",
                    "message": f"No compliance statement for: {', '.join(missing_specs[:3])}.",
                }
            )
        if not quote.payment_terms:
            flags.append({"type": "no_payment_terms", "severity": "info", "message": "Payment terms were not stated."})
        if request.delivery_days is not None and quote.delivery_days > request.delivery_days:
            flags.append(
                {
                    "type": "delivery_exceeds_requirement",
                    "severity": "warning",
                    "message": f"Quoted {quote.delivery_days} days vs buyer requirement of {request.delivery_days} days.",
                }
            )
        entries.append(
            {
                "quotation_id": str(quote.id),
                "quotation_version": quote.version_number,
                "status": quote.status.value,
                "items": [
                    {
                        "description": it.description,
                        "unit": it.unit,
                        "quantity": float(it.quantity),
                        "unit_price": float(it.unit_price),
                        "amount": float(it.amount),
                    }
                    for it in items
                ],
                "items_subtotal": float(quote.items_subtotal),
                "negotiated_adjustment": float(quote.negotiated_adjustment),
                "subtotal": float(quote.subtotal),
                "tax_rate": float(quote.tax_rate),
                "tax_amount": float(quote.tax_amount),
                "transport_amount": float(quote.transport_amount),
                "installation_amount": float(quote.installation_amount),
                "other_charges_amount": float(quote.other_charges_amount),
                "total_amount": float(total),
                "effective_unit_price": _money_float(effective_unit) if effective_unit is not None else None,
                "delivery_days": quote.delivery_days,
                "warranty_months": quote.warranty_months,
                "validity_until": quote.validity_until.isoformat() if quote.validity_until else None,
                "spec_compliance": {
                    "reported": len(compliance_list),
                    "complies": complies,
                    "partial": partial,
                    "does_not_comply": does_not,
                    "not_applicable": na,
                    "coverage_percent": coverage,
                    "missing_specs": missing_specs,
                },
                "completeness_percent": completeness,
                "completeness_fields": completeness_fields,
                "flags": flags,
                "tags": [],
            }
        )

    # Objective tags relative to this comparison set only.
    if entries:
        active = [e for e in entries if e["status"] != "withdrawn"] or entries
        lowest = min(active, key=lambda e: e["total_amount"])
        fastest = min(active, key=lambda e: e["delivery_days"])
        compliance_known = [e for e in active if e["spec_compliance"]["coverage_percent"] is not None]
        best_compliance = (
            max(compliance_known, key=lambda e: e["spec_compliance"]["coverage_percent"]) if compliance_known else None
        )
        lowest["tags"].append("Lowest total")
        fastest["tags"].append("Fastest delivery")
        if best_compliance is not None:
            best_compliance["tags"].append("Best spec compliance")
        for entry in active:
            for tag in ("Lowest total", "Fastest delivery", "Best spec compliance"):
                while entry["tags"].count(tag) > 1:
                    entry["tags"].remove(tag)

    totals = [e["total_amount"] for e in entries if e["status"] != "withdrawn"]
    budget_reference: float | None = None
    if request.budget_visibility == BudgetVisibility.RANGE:
        budget_reference = float(request.budget_max) if request.budget_max is not None else None
    elif request.budget_visibility == BudgetVisibility.EXACT:
        budget_reference = float(request.budget_max if request.budget_max is not None else request.budget_min)
    within_budget = [
        e
        for e in entries
        if budget_reference is not None and e["total_amount"] <= budget_reference and e["status"] != "withdrawn"
    ]
    above_budget = [
        e
        for e in entries
        if budget_reference is not None and e["total_amount"] > budget_reference and e["status"] != "withdrawn"
    ]

    summary: dict[str, Any] = {
        "quotation_count": len(entries),
        "active_count": len(totals),
        "lowest_total": min(totals) if totals else None,
        "highest_total": max(totals) if totals else None,
        "average_total": _money_float(sum((_dec(t) for t in totals), Decimal("0")) / len(totals)) if totals else None,
        "spread_amount": _money_float(_dec(max(totals)) - _dec(min(totals)))
        if len(totals) > 1
        else (0.0 if totals else None),
        "lowest_delivery_days": min((e["delivery_days"] for e in entries if e["status"] != "withdrawn"), default=None),
        "buyer_budget_reference": budget_reference,
        "within_budget_count": len(within_budget) if budget_reference is not None else None,
        "above_budget_count": len(above_budget) if budget_reference is not None else None,
    }
    narrative, ai_meta = _analysis_narrative(request, entries, summary)
    return {
        "summary": summary,
        "quotes": entries,
        "narrative": narrative,
        "ai": ai_meta,
        "disclaimer": (
            "Comparison is based solely on the quotations received and the buyer's stated requirement. "
            "It is not a market price benchmark, legal advice, or a recommendation to award."
        ),
    }


def _allowed_numbers(data: Any) -> set[Decimal]:
    out: set[Decimal] = set()

    def walk(value: Any) -> None:
        if isinstance(value, bool) or value is None:
            return
        if isinstance(value, (int, float, Decimal)):
            out.add(Decimal(str(value)).quantize(Decimal("0.01")))
        elif isinstance(value, dict):
            for v in value.values():
                walk(v)
        elif isinstance(value, list):
            for v in value:
                walk(v)

    walk(data)
    return out


def _numbers_grounded(text: str, allowed: set[Decimal]) -> bool:
    for match in re.findall(r"\d[\d,]*(?:\.\d+)?", text):
        value = Decimal(match.replace(",", "")).quantize(Decimal("0.01"))
        if value not in allowed and value != value.to_integral_value():
            return False
        if value not in allowed and value.to_integral_value() not in allowed:
            # Allow small counts (number of quotes/specs/days) present in computed data as integers
            if value not in allowed:
                return False
    return True


def _deterministic_narrative(
    request: ProcurementRequest, entries: list[dict[str, Any]], summary: dict[str, Any]
) -> str:
    if not entries:
        return "No quotations have been received yet. Comparison information will appear here once vendors respond."
    parts: list[str] = []
    parts.append(
        f"{summary['active_count']} active quotation(s) received. Totals (inclusive of taxes and charges as quoted) range from "
        f"₹{summary['lowest_total']:,.2f} to ₹{summary['highest_total']:,.2f}"
        + (f", average ₹{summary['average_total']:,.2f}." if summary["average_total"] is not None else ".")
    )
    active = [e for e in entries if e["status"] != "withdrawn"]
    if active:
        lowest = min(active, key=lambda e: e["total_amount"])
        fastest = min(active, key=lambda e: e["delivery_days"])
        parts.append(f"Lowest total: quotation v{lowest['quotation_version']} at ₹{lowest['total_amount']:,.2f}.")
        if lowest is not fastest:
            parts.append(f"Fastest quoted delivery: {fastest['delivery_days']} day(s).")
        if summary["buyer_budget_reference"] is not None:
            parts.append(
                f"Against your budget reference of ₹{summary['buyer_budget_reference']:,.2f}: "
                f"{summary['within_budget_count']} quotation(s) within budget, {summary['above_budget_count']} above."
            )
        issues = [(e, f) for e in active for f in e["flags"] if f["severity"] == "warning"]
        if issues:
            parts.append(
                "Review flags: " + "; ".join(f"v{e['quotation_version']} — {f['message']}" for e, f in issues[:4]) + "."
            )
        parts.append("Verify scope, specifications, exclusions and commercial terms before awarding.")
    return " ".join(parts)


def _analysis_narrative(
    request: ProcurementRequest, entries: list[dict[str, Any]], summary: dict[str, Any]
) -> tuple[str, dict[str, Any]]:
    settings = get_settings()
    fallback_text = _deterministic_narrative(request, entries, summary)
    meta: dict[str, Any] = {
        "provider": "rules",
        "model": "onvora-comparison-v1",
        "status": "success",
        "fallback": False,
    }
    if not settings.ai_enabled or not entries:
        return fallback_text, meta
    facts = {"summary": summary, "quotes": [{k: v for k, v in e.items() if k != "items"} for e in entries]}
    system = (
        "You are ONVORA Quotation Analysis. Using ONLY the JSON facts provided, write a concise, neutral comparison "
        "narrative (<= 900 characters) for a procurement buyer. Mention totals only if they appear in the facts. "
        'Do not invent market prices, ratings, savings, or recommendations to award. Return JSON: {"summary": "..."}.'
    )
    try:
        raw, _ = _call_llm(system, json.dumps(facts, default=str))
        parsed = LLMAnalysis.model_validate(raw)
        allowed = _allowed_numbers(facts)
        if not _numbers_grounded(parsed.summary, allowed):
            raise ValueError("Narrative contained numbers not present in the computed comparison")
        return parsed.summary, {
            "provider": settings.ai_provider,
            "model": settings.ai_model,
            "status": "success",
            "fallback": False,
        }
    except Exception as exc:  # noqa: BLE001 - fallback on any failure
        logger.warning("ai.analysis_fallback error=%s", type(exc).__name__)
        return fallback_text, {
            "provider": "rules",
            "model": "onvora-comparison-v1",
            "status": "fallback",
            "fallback": True,
            "fallback_reason": "AI analysis unavailable or failed validation; deterministic summary used.",
        }


# --------------------------------------------------------------------------- negotiation assistant
def draft_negotiation_message(
    *,
    party: str,
    intent: str,
    notes: str | None,
    request_title: str,
    reference_code: str,
    quote_total: float,
    quote_version: int,
    vendor_name: str,
    organisation_name: str,
) -> dict[str, Any]:
    """Return a negotiation draft. Never sent automatically — the user must edit and send."""
    settings = get_settings()
    note_text = (notes or "").strip()
    if party == "buyer":
        if intent == "clarification":
            template = (
                f'Hello {vendor_name} team,\n\nThank you for quotation v{quote_version} for "{request_title}" '
                f"(ref {reference_code}). Before we evaluate further, could you please clarify:\n"
                f"- {note_text or 'the specifications and scope included in your quotation'}\n\n"
                "Kindly confirm whether there are any exclusions or assumptions we should consider.\n\nRegards,\n"
                f"{organisation_name}"
            )
        elif intent == "counter_offer":
            template = (
                f'Hello {vendor_name} team,\n\nThank you for quotation v{quote_version} for "{request_title}" '
                f"(ref {reference_code}). Our current quotation total is ₹{quote_total:,.2f}. "
                f"Based on our budget and scope review, we would like to discuss revised commercial terms"
                f"{': ' + note_text if note_text else '.'}\n\n"
                "Please share a revised quotation reflecting the revised price, delivery timeline and payment terms.\n\nRegards,\n"
                f"{organisation_name}"
            )
        else:
            template = (
                f'Hello {vendor_name} team,\n\nWe are reviewing quotation v{quote_version} for "{request_title}" '
                f"(ref {reference_code}). {note_text or 'We will revert with our evaluation shortly.'}\n\n"
                f"Regards,\n{organisation_name}"
            )
    else:
        if intent == "clarification":
            template = (
                f"Hello {organisation_name} team,\n\nThank you for your query on quotation v{quote_version} for "
                f'"{request_title}" (ref {reference_code}). {note_text or "Please let us know which points need clarification."}\n\n'
                "We will respond with full details shortly.\n\nRegards,\n"
                f"{vendor_name}"
            )
        elif intent == "counter_offer":
            template = (
                f'Hello {organisation_name} team,\n\nThank you for the discussion on "{request_title}" '
                f"(ref {reference_code}). Our current quotation total is ₹{quote_total:,.2f}. "
                f"We have reviewed your request and would like to propose revised terms"
                f"{': ' + note_text if note_text else '.'}\n\n"
                "Please review and let us know if this works for you.\n\nRegards,\n"
                f"{vendor_name}"
            )
        else:
            template = (
                f"Hello {organisation_name} team,\n\nThank you for considering our quotation v{quote_version} for "
                f'"{request_title}" (ref {reference_code}). {note_text or "We remain available for any clarifications."}\n\n'
                f"Regards,\n{vendor_name}"
            )

    meta: dict[str, Any] = {"provider": "rules", "model": "onvora-draft-v1", "status": "success", "fallback": False}
    message = template
    if settings.ai_enabled:
        facts = {
            "party": party,
            "intent": intent,
            "buyer_notes": note_text,
            "request_title": request_title,
            "reference_code": reference_code,
            "quotation_version": quote_version,
            "quotation_total": quote_total,
            "vendor_name": vendor_name,
            "organisation_name": organisation_name,
        }
        system = (
            "You are ONVORA Negotiation Assistant. Draft a professional, polite procurement negotiation message "
            "(<= 1200 characters) from the given party. Use only the provided facts. Do not invent prices, discounts, "
            'deadlines or commitments; if the user gave notes, reflect them faithfully. Return JSON: {"message": "..."}.'
        )
        try:
            raw, _ = _call_llm(system, json.dumps(facts))
            parsed = LLMDraft.model_validate(raw)
            allowed = _allowed_numbers(facts) | {Decimal(str(quote_total)).quantize(Decimal("0.01"))}
            if not _numbers_grounded(parsed.message, allowed):
                raise ValueError("Draft introduced numbers not in the facts")
            message = parsed.message
            meta = {
                "provider": settings.ai_provider,
                "model": settings.ai_model,
                "status": "success",
                "fallback": False,
            }
        except Exception as exc:  # noqa: BLE001
            logger.warning("ai.draft_fallback error=%s", type(exc).__name__)
            meta = {
                "provider": "rules",
                "model": "onvora-draft-v1",
                "status": "fallback",
                "fallback": True,
                "fallback_reason": "AI draft unavailable or failed validation; template draft used.",
            }
    return {
        "draft": message,
        "disclaimer": "AI-assisted draft. Review and edit before sending; nothing is sent automatically.",
        **meta,
    }


def record_ai_session(
    db: Session,
    *,
    agent: AIAgent,
    user_id: uuid.UUID | None,
    organisation_id: uuid.UUID | None,
    vendor_id: uuid.UUID | None,
    provider: str,
    model: str,
    input_hash: str,
    output: dict[str, Any],
    latency_ms: int = 0,
    status: AIStatus = AIStatus.SUCCESS,
) -> AIAgentSession:
    session = AIAgentSession(
        agent=agent,
        user_id=user_id,
        organisation_id=organisation_id,
        vendor_id=vendor_id,
        provider=provider,
        model=model,
        prompt_version=PROMPT_VERSION,
        input_hash=input_hash,
        output=output,
        schema_valid=True,
        latency_ms=latency_ms,
        status=status,
    )
    db.add(session)
    db.flush()
    return session
