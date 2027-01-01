"""Explainable, policy-configurable vendor matching.

Version ``matching-v1.0``. Weights come from ``matching_weight_configs`` (category
override → platform default) and must sum to 100.

Missing data is never treated as a perfect score: an unknown factor contributes 0
points while its weight stays in the denominator, the factor is listed under
``unknown_criteria``, and ``data_completeness`` reports how much of the weight
could actually be evaluated.
"""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.award import PurchaseOrder, Review
from app.models.core import Category, MatchingWeightConfig
from app.models.enums import (
    ComplianceLevel,
    PurchaseOrderStatus,
    VerificationStatus,
)
from app.models.quotation import Quotation, QuotationStatus
from app.models.request import ProcurementRequest, RequestSpecification, VendorMatch
from app.models.vendor import (
    CatalogueItem,
    Vendor,
    VendorCategory,
    VendorServiceLocation,
)

SCORE_VERSION = "matching-v1.0"
DEFAULT_WEIGHTS: dict[str, float] = {
    "category": 25.0,
    "specification": 20.0,
    "location": 15.0,
    "price": 15.0,
    "delivery": 10.0,
    "reliability": 15.0,
}
FACTOR_LABELS = {
    "category": "Category match",
    "specification": "Specification match",
    "location": "Location / serviceability",
    "price": "Price competitiveness",
    "delivery": "Delivery fit",
    "reliability": "Vendor reliability",
}
QUOTE_ACTIVE_STATUSES = {
    QuotationStatus.SUBMITTED,
    QuotationStatus.CLARIFICATION_REQUESTED,
    QuotationStatus.REVISED,
}

_TOKEN_RE = re.compile(r"[a-z0-9]+")


def _tokens(text: str | None) -> set[str]:
    return {t for t in _TOKEN_RE.findall((text or "").lower()) if len(t) > 1}


def _norm(text: str | None) -> str:
    return " ".join(_TOKEN_RE.findall((text or "").lower()))


def _value_text(value: object) -> str:
    """Flatten catalogue specification values (which may be lists or nested dicts) to text."""
    if value is None:
        return ""
    if isinstance(value, dict):
        return " ".join(f"{k} {_value_text(v)}" for k, v in value.items())
    if isinstance(value, (list, tuple, set)):
        return " ".join(_value_text(v) for v in value)
    return str(value)


@dataclass
class VendorBundle:
    vendor: Vendor
    category_ids: set[uuid.UUID] = field(default_factory=set)
    locations: list[VendorServiceLocation] = field(default_factory=list)
    catalogue: list[CatalogueItem] = field(default_factory=list)
    rating_avg: float | None = None
    rating_count: int = 0
    completed_orders: int = 0
    quoted_delivery_days: int | None = None
    quoted_total: float | None = None


def get_weights_config(db: Session, category_id: uuid.UUID | None) -> tuple[dict[str, float], int]:
    row = None
    if category_id:
        row = db.execute(
            select(MatchingWeightConfig).where(MatchingWeightConfig.scope_key == f"category:{category_id}")
        ).scalar_one_or_none()
    if row is None:
        row = db.execute(
            select(MatchingWeightConfig).where(MatchingWeightConfig.scope_key == "default")
        ).scalar_one_or_none()
    if row is None:
        return dict(DEFAULT_WEIGHTS), 1
    weights = {key: float(row.weights.get(key, DEFAULT_WEIGHTS[key])) for key in DEFAULT_WEIGHTS}
    return weights, row.version


def load_vendor_bundles(
    db: Session,
    *,
    vendor_ids: list[uuid.UUID] | None = None,
    request_id: uuid.UUID | None = None,
) -> dict[uuid.UUID, VendorBundle]:
    vendor_query = select(Vendor).where(Vendor.is_active.is_(True))
    if vendor_ids is not None:
        if not vendor_ids:
            return {}
        vendor_query = vendor_query.where(Vendor.id.in_(vendor_ids))
    vendors = db.execute(vendor_query.order_by(Vendor.display_name.asc()).limit(300)).scalars().all()
    ids = [v.id for v in vendors]
    if not ids:
        return {}
    bundles = {v.id: VendorBundle(vendor=v) for v in vendors}

    for vc in db.execute(select(VendorCategory).where(VendorCategory.vendor_id.in_(ids))).scalars():
        bundles[vc.vendor_id].category_ids.add(vc.category_id)
    for loc in db.execute(select(VendorServiceLocation).where(VendorServiceLocation.vendor_id.in_(ids))).scalars():
        bundles[loc.vendor_id].locations.append(loc)
    for item in db.execute(
        select(CatalogueItem).where(CatalogueItem.vendor_id.in_(ids), CatalogueItem.is_active.is_(True))
    ).scalars():
        bundles[item.vendor_id].catalogue.append(item)

    rating_rows = db.execute(
        select(Review.vendor_id, func.avg(Review.rating), func.count(Review.id))
        .where(Review.vendor_id.in_(ids))
        .group_by(Review.vendor_id)
    ).all()
    for vendor_id, avg_rating, count in rating_rows:
        bundles[vendor_id].rating_avg = float(avg_rating) if avg_rating is not None else None
        bundles[vendor_id].rating_count = int(count)

    order_rows = db.execute(
        select(PurchaseOrder.vendor_id, func.count(PurchaseOrder.id))
        .where(PurchaseOrder.vendor_id.in_(ids), PurchaseOrder.status == PurchaseOrderStatus.COMPLETED)
        .group_by(PurchaseOrder.vendor_id)
    ).all()
    for vendor_id, count in order_rows:
        bundles[vendor_id].completed_orders = int(count)

    if request_id:
        quote_rows = db.execute(
            select(Quotation).where(
                Quotation.request_id == request_id,
                Quotation.vendor_id.in_(ids),
                Quotation.status.in_(QUOTE_ACTIVE_STATUSES),
            )
        ).scalars()
        for quote in quote_rows:
            bundles[quote.vendor_id].quoted_delivery_days = quote.delivery_days
            bundles[quote.vendor_id].quoted_total = float(quote.total_amount)
    return bundles


def _factor(key: str, weight: float, score: float | None, status: str, reason: str) -> dict:
    weighted = round(weight * (score or 0.0) / 100.0, 2)
    return {
        "key": key,
        "label": FACTOR_LABELS[key],
        "weight": round(weight, 2),
        "score": round(score, 1) if score is not None else None,
        "weighted_points": weighted,
        "status": status,  # matched | partial | unknown | unsatisfied
        "reason": reason,
    }


def _score_category(request: ProcurementRequest, bundle: VendorBundle, category_name: str) -> dict:
    if request.category_id in bundle.category_ids:
        return _factor("category", 0, 100.0, "matched", f"Offers {category_name}")
    return _factor("category", 0, 0.0, "unsatisfied", f"Does not list {category_name} as a capability")


def _score_specification(request: ProcurementRequest, bundle: VendorBundle, specs: list[RequestSpecification]) -> dict:
    considered = [s for s in specs if s.name.strip()]
    if not considered:
        return _factor(
            "specification", 0, None, "unknown", "Request has no structured specifications to compare against"
        )
    category_items = [i for i in bundle.catalogue if i.category_id == request.category_id]
    if not category_items:
        return _factor(
            "specification", 0, None, "unknown", "No catalogue items in this category to verify specifications"
        )
    catalogue_text = _norm(
        " ".join(
            " ".join(
                [
                    i.name or "",
                    i.description or "",
                    " ".join(f"{k} {_value_text(v)}" for k, v in (i.specifications or {}).items()),
                ]
            )
            for i in category_items
        )
    )
    catalogue_tokens = _tokens(catalogue_text)
    key_values: list[tuple[str, str]] = []
    for item in category_items:
        for k, v in (item.specifications or {}).items():
            key_values.append((_norm(str(k)), _norm(_value_text(v))))

    total_evidence = 0.0
    matched_names: list[str] = []
    partial_names: list[str] = []
    missing_names: list[str] = []
    for spec in considered:
        name_norm = _norm(spec.name)
        name_tokens = _tokens(spec.name)
        value_tokens = _tokens(spec.value)
        evidence = 0.0
        for key, val in key_values:
            key_match = key == name_norm or (name_norm and (name_norm in key or key in name_norm))
            if not key_match:
                continue
            if value_tokens and val:
                overlap = len(value_tokens & set(val.split())) / max(len(value_tokens), 1)
                evidence = max(evidence, 1.0 if overlap >= 0.6 else 0.5)
            else:
                evidence = max(evidence, 1.0)
            break
        if evidence == 0.0 and name_tokens and value_tokens:
            if name_tokens <= catalogue_tokens and value_tokens <= catalogue_tokens:
                evidence = 1.0
            elif name_tokens <= catalogue_tokens:
                evidence = 0.5
        elif evidence == 0.0 and name_tokens and not value_tokens and name_tokens <= catalogue_tokens:
            evidence = 0.75
        total_evidence += evidence
        if evidence >= 0.99:
            matched_names.append(spec.name)
        elif evidence > 0:
            partial_names.append(spec.name)
        else:
            missing_names.append(spec.name)

    ratio = total_evidence / len(considered)
    score = round(ratio * 100.0, 1)
    if ratio >= 0.75:
        status = "matched"
    elif ratio > 0:
        status = "partial"
    else:
        status = "unsatisfied"
    parts = [f"{len(matched_names)}/{len(considered)} specifications evidenced in catalogue"]
    if missing_names:
        parts.append("no evidence for: " + ", ".join(missing_names[:4]))
    return _factor("specification", 0, score, status, "; ".join(parts))


def _score_location(request: ProcurementRequest, bundle: VendorBundle) -> dict:
    if not bundle.locations:
        return _factor("location", 0, None, "unknown", "Vendor has not listed serviceable locations")
    city = _norm(request.delivery_location_city)
    state_code = request.delivery_location_state_code
    for loc in bundle.locations:
        if loc.state_code == state_code and loc.city and _norm(loc.city) == city:
            return _factor("location", 0, 100.0, "matched", f"Serviceable in {request.delivery_location_city}")
    for loc in bundle.locations:
        if loc.state_code == state_code:
            return _factor(
                "location",
                0,
                75.0,
                "partial",
                f"Serviceable across {request.delivery_location_state}; {request.delivery_location_city} not explicitly listed",
            )
    return _factor(
        "location",
        0,
        0.0,
        "unsatisfied",
        f"Not listed as serviceable in {request.delivery_location_city}, {request.delivery_location_state}",
    )


def _score_price(request: ProcurementRequest, bundle: VendorBundle) -> dict:
    reference_total = request.budget_max if request.budget_max is not None else request.budget_min
    ref_unit = (Decimal(str(reference_total)) / Decimal(str(request.quantity))) if reference_total is not None else None
    candidate_unit: Decimal | None = None
    source = ""
    if bundle.quoted_total is not None:
        candidate_unit = Decimal(str(bundle.quoted_total)) / Decimal(str(request.quantity))
        source = "Submitted quotation total"
    else:
        prices = [
            Decimal(str(item.indicative_price))
            for item in bundle.catalogue
            if item.category_id == request.category_id
            and item.indicative_price is not None
            and (item.unit or "").strip().lower() == (request.unit or "").strip().lower()
        ]
        if prices:
            candidate_unit = min(prices)
            source = "Indicative catalogue price"
    if ref_unit is None or candidate_unit is None or ref_unit <= 0:
        return _factor(
            "price",
            0,
            None,
            "unknown",
            "No comparable price evidence (requires a buyer budget reference and a matching quote or catalogue price)",
        )
    ratio = float(candidate_unit / ref_unit)
    if ratio <= 0.5:
        score = 100.0
    elif ratio <= 1.0:
        score = 80.0 + 20.0 * (1.0 - ratio) / 0.5
    elif ratio < 2.0:
        score = 80.0 * (2.0 - ratio)
    else:
        score = 0.0
    if ratio <= 1.0:
        status = "matched"
    elif ratio < 1.5:
        status = "partial"
    else:
        status = "unsatisfied"
    reason = (
        f"{source} ≈ ₹{candidate_unit.quantize(Decimal('0.01'))}/unit vs buyer reference ≈ "
        f"₹{ref_unit.quantize(Decimal('0.01'))}/unit ({ratio * 100:.0f}% of reference)"
    )
    return _factor("price", 0, round(score, 1), status, reason)


def _score_delivery(request: ProcurementRequest, bundle: VendorBundle) -> dict:
    threshold_days: int | None = request.delivery_days
    if threshold_days is None and request.required_by_date is not None:
        threshold_days = (request.required_by_date - datetime.now(UTC).date()).days
    if threshold_days is None:
        return _factor("delivery", 0, None, "unknown", "Buyer has not set a required delivery timeline")
    if bundle.quoted_delivery_days is None:
        return _factor("delivery", 0, None, "unknown", "No delivery timeline evidence yet (awaiting a quotation)")
    quoted = bundle.quoted_delivery_days
    if quoted <= threshold_days:
        return _factor("delivery", 0, 100.0, "matched", f"Quoted {quoted} days vs required ≤ {threshold_days} days")
    excess_ratio = (quoted - threshold_days) / max(threshold_days, 1)
    score = max(0.0, round(100.0 - excess_ratio * 100.0, 1))
    return _factor("delivery", 0, score, "partial", f"Quoted {quoted} days exceeds required ≤ {threshold_days} days")


def _score_reliability(bundle: VendorBundle) -> dict:
    vendor = bundle.vendor
    evidence: list[str] = []
    score = 0.0
    if vendor.verification_status == VerificationStatus.VERIFIED:
        score += 60.0
        evidence.append("Business verification verified")
    elif vendor.verification_status == VerificationStatus.PENDING:
        evidence.append("Verification pending review (not counted)")
    if bundle.completed_orders > 0:
        pts = min(bundle.completed_orders / 5.0, 1.0) * 20.0
        score += pts
        evidence.append(f"{bundle.completed_orders} completed order(s)")
    if bundle.rating_count > 0 and bundle.rating_avg is not None:
        pts = min(max(bundle.rating_avg, 0.0) / 5.0, 1.0) * 20.0
        score += pts
        evidence.append(f"{bundle.rating_avg:.1f}★ from {bundle.rating_count} review(s)")
    if not evidence or (
        vendor.verification_status != VerificationStatus.VERIFIED
        and bundle.completed_orders == 0
        and bundle.rating_count == 0
    ):
        return _factor("reliability", 0, None, "unknown", "No verification, completed orders, or reviews on record yet")
    score = round(min(score, 100.0), 1)
    status = "matched" if score >= 70 else "partial" if score >= 35 else "unsatisfied"
    return _factor("reliability", 0, score, status, "; ".join(evidence))


def evaluate_bundle(
    request: ProcurementRequest,
    bundle: VendorBundle,
    specs: list[RequestSpecification],
    *,
    category_name: str,
    weights: dict[str, float],
    config_version: int,
) -> dict:
    factors = [
        _score_category(request, bundle, category_name),
        _score_specification(request, bundle, specs),
        _score_location(request, bundle),
        _score_price(request, bundle),
        _score_delivery(request, bundle),
        _score_reliability(bundle),
    ]
    for factor in factors:
        factor["weight"] = round(weights.get(factor["key"], 0.0), 2)
        factor["weighted_points"] = round(factor["weight"] * (factor["score"] or 0.0) / 100.0, 2)

    total = round(sum(f["weighted_points"] for f in factors), 2)
    known_weight = round(sum(f["weight"] for f in factors if f["status"] != "unknown"), 2)
    completeness = round(min(known_weight, 100.0), 2)

    def brief(f: dict) -> dict:
        return {
            "key": f["key"],
            "label": f["label"],
            "score": f["score"],
            "weight": f["weight"],
            "weighted_points": f["weighted_points"],
            "reason": f["reason"],
        }

    unknown = [brief(f) for f in factors if f["status"] == "unknown"]
    return {
        "score": total,
        "score_version": SCORE_VERSION,
        "config_version": config_version,
        "data_completeness": completeness,
        "breakdown": factors,
        "matched_criteria": [brief(f) for f in factors if f["status"] == "matched"],
        "partial_criteria": [brief(f) for f in factors if f["status"] == "partial"],
        "unsatisfied_criteria": [brief(f) for f in factors if f["status"] == "unsatisfied"],
        "unknown_criteria": unknown,
        "completeness_note": (
            f"Based on incomplete information: {completeness:.0f}% of scoring weight had evidence; "
            f"{', '.join(f['label'] for f in unknown)} could not be evaluated."
            if unknown
            else None
        ),
        "disclaimer": "Recommended match, not a guarantee of suitability. Buyer makes the final decision.",
    }


def evaluate_request_for_vendor(
    db: Session,
    request: ProcurementRequest,
    vendor_id: uuid.UUID,
    *,
    category_name: str | None = None,
    specs: list[RequestSpecification] | None = None,
    bundle: VendorBundle | None = None,
) -> dict | None:
    bundles = load_vendor_bundles(db, vendor_ids=[vendor_id], request_id=request.id)
    bundle = bundles.get(vendor_id)
    if not bundle:
        return None
    if category_name is None:
        category = db.get(Category, request.category_id)
        category_name = category.name if category else "requested category"
    if specs is None:
        specs = list(
            db.execute(
                select(RequestSpecification)
                .where(RequestSpecification.request_id == request.id)
                .order_by(RequestSpecification.display_order.asc())
            ).scalars()
        )
    weights, config_version = get_weights_config(db, request.category_id)
    return evaluate_bundle(
        request, bundle, specs, category_name=category_name, weights=weights, config_version=config_version
    )


def compute_and_store_matches(db: Session, request: ProcurementRequest, *, persist: bool = True) -> list[dict]:
    """Evaluate all active vendors for a request and upsert ``vendor_matches``."""
    category = db.get(Category, request.category_id)
    category_name = category.name if category else "requested category"
    specs = list(
        db.execute(
            select(RequestSpecification)
            .where(RequestSpecification.request_id == request.id)
            .order_by(RequestSpecification.display_order.asc())
        ).scalars()
    )
    weights, config_version = get_weights_config(db, request.category_id)
    bundles = load_vendor_bundles(db, request_id=request.id)
    results: list[dict] = []
    for _vendor_id, bundle in bundles.items():
        match = evaluate_bundle(
            request, bundle, specs, category_name=category_name, weights=weights, config_version=config_version
        )
        results.append({"vendor": bundle.vendor, "match": match})
    results.sort(key=lambda r: (-r["match"]["score"], r["vendor"].display_name.lower()))

    if persist:
        existing = {
            m.vendor_id: m
            for m in db.execute(select(VendorMatch).where(VendorMatch.request_id == request.id)).scalars()
        }
        now = datetime.now(UTC)
        seen: set[uuid.UUID] = set()
        for item in results:
            vendor = item["vendor"]
            match = item["match"]
            seen.add(vendor.id)
            row = existing.get(vendor.id)
            payload = {
                "score": match["score"],
                "score_version": SCORE_VERSION,
                "breakdown": match["breakdown"],
                "matched_criteria": match["matched_criteria"],
                "unknown_criteria": match["unknown_criteria"],
                "unsatisfied_criteria": match["unsatisfied_criteria"],
                "data_completeness": match["data_completeness"],
                "computed_at": now,
            }
            if row:
                for key, value in payload.items():
                    setattr(row, key, value)
            else:
                db.add(VendorMatch(request_id=request.id, vendor_id=vendor.id, **payload))
        for vendor_id, row in existing.items():
            if vendor_id not in seen:
                db.delete(row)
        db.flush()
    return results


def quote_compliance_levels() -> list[str]:
    return [level.value for level in ComplianceLevel]
