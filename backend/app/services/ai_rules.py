"""Deterministic Requirement Intelligence (rules engine).

Always available, even with no LLM configured. Converts a free-text buyer brief
like “I need 100 ergonomic office chairs in Lucknow, good quality, within 15
days.” into a structured, schema-validated draft with missing-detail detection,
clarifying questions and realism flags. It never invents prices: budget fields
are populated only when the buyer states them.
"""

from __future__ import annotations

import re
from datetime import UTC, date, datetime, timedelta
from typing import Any

from app.data.categories import STATES_BY_CITY

SCHEMA_VERSION = "req-intel-v1"
METHOD = "rules"
MODEL = "onvora-rules-v1"

MULTIPLIERS: dict[str, float] = {
    "k": 1_000,
    "thousand": 1_000,
    "l": 100_000,
    "lac": 100_000,
    "lacs": 100_000,
    "lakh": 100_000,
    "lakhs": 100_000,
    "cr": 10_000_000,
    "crore": 10_000_000,
    "crores": 10_000_000,
}
MULT_RE = r"(?:lakhs?|lacs?|crores?|cr|k|thousand|l)\b"

UNIT_NOUNS = [
    "air conditioners",
    "air conditioner",
    "split acs",
    "split ac",
    "acs",
    "ac",
    "ergonomic chairs",
    "office chairs",
    "chairs",
    "chair",
    "workstations",
    "workstation",
    "tables",
    "table",
    "desks",
    "desk",
    "sofas",
    "sofa",
    "cabinets",
    "cabinet",
    "laptops",
    "laptop",
    "desktops",
    "desktop",
    "monitors",
    "monitor",
    "printers",
    "printer",
    "scanners",
    "scanner",
    "servers",
    "server",
    "ups",
    "routers",
    "router",
    "switches",
    "switch",
    "tablets",
    "tablet",
    "projectors",
    "projector",
    "hard disks",
    "ssds",
    "ssd",
    "units",
    "unit",
    "pieces",
    "piece",
    "pcs",
    "nos",
    "numbers",
    "sets",
    "set",
    "kits",
    "kit",
    "pairs",
    "pair",
    "boxes",
    "box",
    "cartons",
    "carton",
    "pallets",
    "pallet",
    "bottles",
    "bottle",
    "pouches",
    "pouch",
    "bags",
    "bag",
    "plates",
    "plate",
    "people",
    "persons",
    "person",
    "pax",
    "staff",
    "workers",
    "worker",
    "guards",
    "guard",
    "employees",
    "headcount",
    "manpower",
    "shirts",
    "shirt",
    "t-shirts",
    "t-shirt",
    "trousers",
    "trouser",
    "uniforms",
    "uniform",
    "helmets",
    "helmet",
    "shoes",
    "pairs of shoes",
    "gloves",
    "glove",
    "masks",
    "mask",
    "extinguishers",
    "extinguisher",
    "bulbs",
    "bulb",
    "lights",
    "light",
    "fans",
    "fan",
    "cables",
    "cable",
    "machines",
    "machine",
    "pumps",
    "pump",
    "motors",
    "motor",
    "compressors",
    "compressor",
    "cartridges",
    "cartridge",
    "toners",
    "toner",
    "notebooks",
    "notebook",
    "pens",
    "pen",
    "folders",
    "folder",
    "reams",
    "ream",
    "packets",
    "packet",
    "licenses",
    "licences",
    "license",
    "licence",
    "users",
    "user",
    "seats",
    "seat",
    "shipments",
    "shipment",
    "trips",
    "trip",
    "consignments",
    "consignment",
]
_UNIT_PATTERN = re.compile(r"\b(" + "|".join(re.escape(u) for u in sorted(UNIT_NOUNS, key=len, reverse=True)) + r")\b")

EXCLUDED_UNIT_AFTER = re.compile(
    r"^\s*(?:%|percent|per\s?cent|days?\b|weeks?\b|months?\b|years?\b|yrs?\b|hours?\b|hrs?\b|minutes?\b|"
    r"am\b|pm\b|kg\b|kgs\b|kilograms?\b|grams?\b|gm\b|gb\b|tb\b|mb\b|mm\b|cm\b|inch(?:es)?\b|ft\b|feet\b|"
    r"sq\.?\s?ft\b|sqft\b|square\s+feet\b|w\b|watts?\b|kw\b|kva\b|v\b|volts?\b|amp[s]?\b|hz\b|ghz\b|mah\b|"
    r"tons?\b|tonnes?\b|litres?\b|liters?\b|ltr\b|ml\b|gsm\b|ply\b|star\b|km\b|kms\b|kilometers?\b|"
    r"lakhs?\b|lacs?\b|crores?\b|cr\b|k\b|thousand\b|l\b|st\b|nd\b|rd\b|th\b|[-/]\d)",
    re.IGNORECASE,
)

WORD_NUMBERS = {
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
    "eleven": 11,
    "twelve": 12,
    "fifteen": 15,
    "twenty": 20,
    "thirty": 30,
    "fifty": 50,
    "hundred": 100,
}

MONTHS = {
    "jan": 1,
    "feb": 2,
    "mar": 3,
    "apr": 4,
    "may": 5,
    "jun": 6,
    "jul": 7,
    "aug": 8,
    "sep": 9,
    "oct": 10,
    "nov": 11,
    "dec": 12,
}
MONTH_RE = r"(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"


def _to_number(raw: str) -> float:
    return float(raw.replace(",", ""))


def _clean_money(value: float) -> float:
    return round(value, 2)


def _find_location(text: str) -> tuple[dict[str, str | None] | None, list[str]]:
    lower = text.lower()
    found: list[tuple[int, str, str, str]] = []
    for city, (state, code) in sorted(STATES_BY_CITY.items(), key=lambda kv: -len(kv[0])):
        match = re.search(r"\b" + re.escape(city.strip()) + r"\b", lower)
        if match:
            found.append((match.start(), city.strip(), state, code))
    if not found:
        return None, []
    found.sort(key=lambda item: item[0])
    first_pos, city, state, code = found[0]
    # Drop overlapping shorter matches (e.g. "delhi" inside "new delhi").
    unique_cities: list[str] = []
    for _, c, _, _ in found:
        if not any(c != other and c in other for other in unique_cities):
            unique_cities.append(c)
        if len(unique_cities) >= 3:
            break
    return {"city": city.title(), "state": state, "state_code": code}, unique_cities[1:]


def parse_budget(text: str) -> dict[str, Any]:
    lower = text.lower()
    currency_re = r"(?:₹|rs\.?|inr)\s*"
    # Range: "₹4,00,000 - ₹5,00,000", "4.5L - 5L", "4-5 lakh"
    range_re = re.compile(
        rf"(?P<pre>{currency_re}|(?:budget|between)\s*(?:of|is|:)?\s*)?"
        rf"(?P<a>\d[\d,]*(?:\.\d+)?)\s*(?P<ma>{MULT_RE})?\s*(?:-|–|—|\bto\b)\s*"
        rf"(?:{currency_re})?(?P<b>\d[\d,]*(?:\.\d+)?)\s*(?P<mb>{MULT_RE})?",
        re.IGNORECASE,
    )
    for match in range_re.finditer(lower):
        pre = (match.group("pre") or "").strip()
        ma, mb = match.group("ma"), match.group("mb")
        after = lower[match.end() : match.end() + 12]
        if re.match(r"^\s*(?:days?|weeks?|months?|years?|%|percent|pcs|pieces|units|people|persons|kg|tons?)\b", after):
            continue
        if not (pre or ma or mb):
            continue
        if not (pre or re.search(r"₹|rs|inr|budget|price|cost|spend", pre)):
            # No currency marker before; require a multiplier to qualify ("4-5 lakh").
            if not (ma or mb):
                continue
        a_val = _to_number(match.group("a"))
        b_val = _to_number(match.group("b"))
        mult_a = MULTIPLIERS.get((ma or mb or "").lower(), 1) if (ma or mb) else 1
        mult_b = MULTIPLIERS.get((mb or ma or "").lower(), 1) if (ma or mb) else 1
        a_val *= mult_a
        b_val *= mult_b
        if a_val > 10_000_000_000 or b_val > 10_000_000_000:
            continue
        return {
            "budget_min": _clean_money(min(a_val, b_val)),
            "budget_max": _clean_money(max(a_val, b_val)),
            "raw": match.group(0).strip(),
        }

    single_patterns = [
        rf"(?:{currency_re})(?P<a>\d[\d,]*(?:\.\d+)?)\s*(?P<m>{MULT_RE})?",
        rf"\b(?:budget(?:\s+is|\s+of|\s*:)?|under|max(?:imum)?|upto|up to|around|approx(?:imately)?|not more than)\s*(?:{currency_re})?(?P<a>\d[\d,]*(?:\.\d+)?)\s*(?P<m>{MULT_RE})?",
    ]
    for pattern in single_patterns:
        for match in re.finditer(pattern, lower):
            after = lower[match.end() : match.end() + 12]
            if re.match(
                r"^\s*(?:days?|weeks?|months?|years?|%|percent|pcs|pieces|units|people|persons|kg|tons?)\b", after
            ):
                continue
            multiplier = (match.group("m") or "").lower()
            raw_num = _to_number(match.group("a"))
            if pattern is single_patterns[1] and not multiplier and raw_num < 1000:
                continue
            value = raw_num * MULTIPLIERS.get(multiplier, 1)
            if value <= 0 or value > 10_000_000_000:
                continue
            return {"budget_min": None, "budget_max": _clean_money(value), "raw": match.group(0).strip()}
    return {"budget_min": None, "budget_max": None, "raw": None}


def parse_quantity(text: str, default_unit: str | None = None) -> dict[str, Any]:
    candidates: list[dict[str, Any]] = []
    for match in re.finditer(r"(?<![\w.])(\d[\d,]*(?:\.\d+)?)(?![\w.])", text):
        raw = match.group(1)
        start, end = match.span()
        before = text[max(0, start - 14) : start].lower()
        after = text[end : end + 48]
        if EXCLUDED_UNIT_AFTER.match(after):
            continue
        if re.search(r"(?:₹|rs\.?|inr|budget|under|upto|up to|max(?:imum)?|approx(?:imately)?|around)\s*$", before):
            continue
        if re.search(r"(?:gst|tax|hsn|sac|pin\s*code|pincode|phone|mobile|contact)\s*[:#]?\s*$", before):
            continue
        value = _to_number(raw)
        if value <= 0 or value > 1_000_000_000:
            continue
        unit = None
        unit_match = _UNIT_PATTERN.search(after.lower())
        if unit_match:
            unit = unit_match.group(1)
        else:
            prev_match = re.search(r"([A-Za-z][A-Za-z-]+)\s*(?:[:=\-]\s*)?$", before)
            if prev_match and prev_match.group(1).lower() in set(UNIT_NOUNS):
                unit = prev_match.group(1).lower()
        candidates.append(
            {
                "value": value,
                "raw": raw,
                "unit": unit,
                "pos": start,
                "has_unit": unit is not None,
            }
        )
    if not candidates:
        return {"quantity": None, "unit": default_unit, "raw": None, "alternates": []}
    # Prefer the first number that has an explicit count noun attached.
    chosen = next((c for c in candidates if c["has_unit"]), candidates[0])
    alternates = [c for c in candidates if c is not chosen and c["has_unit"]]
    unit = chosen["unit"]
    if unit:
        unit = "units" if unit in {"pcs", "nos", "numbers", "unit", "units"} else unit
    else:
        unit = default_unit
    quantity: float | int = int(chosen["value"]) if float(chosen["value"]).is_integer() else chosen["value"]
    return {"quantity": quantity, "unit": unit, "raw": chosen["raw"], "alternates": alternates}


def parse_deadline(text: str, today: date | None = None) -> dict[str, Any]:
    today = today or datetime.now(UTC).date()
    lower = text.lower()

    # Relative phrases first.
    if re.search(r"\btomorrow\b", lower):
        target = today + timedelta(days=1)
        return {"required_by_date": target.isoformat(), "delivery_days": 1, "raw": "tomorrow"}
    if re.search(r"\bnext week\b", lower):
        return {"required_by_date": (today + timedelta(days=7)).isoformat(), "delivery_days": 7, "raw": "next week"}
    if re.search(r"\bnext month\b", lower):
        return {"required_by_date": (today + timedelta(days=30)).isoformat(), "delivery_days": 30, "raw": "next month"}
    if re.search(r"\bnext year\b", lower):
        return {"required_by_date": (today + timedelta(days=365)).isoformat(), "delivery_days": 365, "raw": "next year"}

    # Explicit dates: ISO, "15 Jan 2027", "15th January", "Jan 15 2027", "15/01/2027".
    date_patterns: list[tuple[re.Pattern[str], str]] = [
        (re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b"), "iso"),
        (re.compile(rf"\b(\d{{1,2}})(?:st|nd|rd|th)?\s+{MONTH_RE}\.?,?\s*(\d{{4}})?", re.IGNORECASE), "dmy"),
        (re.compile(rf"\b{MONTH_RE}\.?\s+(\d{{1,2}})(?:st|nd|rd|th)?,?\s*(\d{{4}})?", re.IGNORECASE), "mdy"),
        (re.compile(r"\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b"), "slash"),
    ]
    for pattern, kind in date_patterns:
        for match in pattern.finditer(lower):
            try:
                if kind == "iso":
                    target = date(int(match.group(1)), int(match.group(2)), int(match.group(3)))
                elif kind == "dmy":
                    month = MONTHS[match.group(2)[:3].lower()]
                    year = int(match.group(3)) if match.group(3) else today.year
                    target = date(year, month, int(match.group(1)))
                    if not match.group(3) and target < today:
                        target = date(today.year + 1, month, int(match.group(1)))
                elif kind == "mdy":
                    month = MONTHS[match.group(1)[:3].lower()]
                    year = int(match.group(3)) if match.group(3) else today.year
                    target = date(year, month, int(match.group(2)))
                    if not match.group(3) and target < today:
                        target = date(today.year + 1, month, int(match.group(2)))
                else:
                    day, month, year_raw = int(match.group(1)), int(match.group(2)), int(match.group(3))
                    year = year_raw + 2000 if year_raw < 100 else year_raw
                    target = date(year, month, day)
            except ValueError:
                continue
            days = (target - today).days
            return {"required_by_date": target.isoformat(), "delivery_days": days, "raw": match.group(0).strip()}

    # Relative durations: "within 15 days", "in 2 weeks", "30-day delivery", "delivery within 1 month".
    duration_re = re.compile(
        r"\b(?:within|in|by|delivery\s+(?:in|within)|lead\s+time\s+of|timeline\s+of|completion\s+(?:in|within))?\s*"
        r"(\d{1,3}|" + "|".join(WORD_NUMBERS) + r")\s*(?:\s*-\s*)?(day|days|week|weeks|month|months)s?\b"
        r"(?:\s*(?:delivery|lead\s+time|turnaround|completion|timeline))?",
        re.IGNORECASE,
    )
    for match in duration_re.finditer(lower):
        context = lower[max(0, match.start() - 25) : match.start()] + match.group(0)
        unit_word = match.group(2).lower()
        # Avoid interpreting quotation validity / warranty periods as delivery deadlines.
        window_before = lower[max(0, match.start() - 30) : match.start()]
        window_after = lower[match.end() : match.end() + 24]
        if re.search(
            r"(?:valid(?:ity)?|quote\s+valid|warranty|guarantee|experience|since|ago|every|per|each|contract\s+period|tenure)\s*(?:of|for|is|:)?\s*$",
            window_before,
        ):
            continue
        if re.search(r"^\s*(?:warranty|guarantee|validity|credit|payment)", window_after):
            continue
        # Require a delivery-ish cue unless unit follows a number right at sentence start.
        has_cue = bool(
            re.search(r"(within|in|by|delivery|lead\s+time|turnaround|completion|timeline|days?\b|deadline)", context)
        )
        if not has_cue:
            continue
        raw_num = match.group(1).lower()
        amount = WORD_NUMBERS.get(raw_num, None) or (int(raw_num) if raw_num.isdigit() else None)
        if amount is None:
            continue
        days = amount * (7 if unit_word.startswith("week") else 30 if unit_word.startswith("month") else 1)
        if days > 3650:
            continue
        return {
            "required_by_date": (today + timedelta(days=days)).isoformat(),
            "delivery_days": days,
            "raw": match.group(0).strip(),
        }
    return {"required_by_date": None, "delivery_days": None, "raw": None}


def _classify_category(
    text: str, taxonomy: list[dict[str, Any]], category_hint: str | None
) -> tuple[dict[str, Any] | None, float, list[dict[str, Any]]]:
    lower = text.lower()
    scored: list[tuple[float, dict[str, Any], list[str]]] = []
    hint = (category_hint or "").strip().lower()
    for cat in taxonomy:
        score = 0.0
        hits: list[str] = []
        for keyword in cat.get("keywords", []):
            kw = keyword.lower().strip()
            if not kw:
                continue
            if " " in kw:
                matched = kw in lower
            else:
                matched = re.search(r"\b" + re.escape(kw) + r"\b", lower) is not None
            if matched:
                score += 1.0 + 0.35 * (len(kw.split()) - 1) + min(len(kw), 14) * 0.02
                hits.append(kw)
        name_tokens = [
            t
            for t in re.findall(r"[a-z]{4,}", cat["name"].lower())
            if t not in {"office", "services", "materials", "equipment", "supplies"}
        ]
        for token in name_tokens:
            if re.search(r"\b" + re.escape(token) + r"\b", lower):
                score += 0.5
        if hint and (hint == cat["slug"].lower() or hint in cat["name"].lower() or hint == cat["name"].lower()):
            score += 6.0
            hits.append("category hint")
        if score > 0:
            scored.append((score, cat, hits))
    scored.sort(key=lambda item: -item[0])
    if not scored:
        return None, 0.0, []
    best_score, best_cat, hits = scored[0]
    confidence = min(0.95, 0.45 + 0.08 * best_score)
    alternatives = [{"slug": c["slug"], "name": c["name"], "score": round(s, 2)} for s, c, _ in scored[1:3]]
    return {"category": best_cat, "hits": hits, "alternatives": alternatives}, confidence, alternatives


def _extract_specs(text: str, template: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    extracted: list[dict[str, Any]] = []
    suggested: list[dict[str, Any]] = []
    for spec in template:
        found: str | None = None
        for pattern in spec.get("patterns") or []:
            try:
                match = re.search(pattern, text, re.IGNORECASE)
            except re.error:
                continue
            if not match:
                continue
            raw = match.group(1) if match.groups() else match.group(0)
            raw = re.sub(r"\s+", " ", raw).strip(" .,-")
            if not raw:
                continue
            if spec.get("type") == "options" and spec.get("options"):
                lowered = raw.lower()
                canonical = next((opt for opt in spec["options"] if opt.lower() == lowered), None)
                if canonical is None:
                    canonical = next(
                        (opt for opt in spec["options"] if lowered in opt.lower() or opt.lower() in lowered), raw
                    )
                raw = canonical
                if lowered in {
                    "height adjustable",
                    "lumbar support",
                    "armrests",
                    "armrest",
                    "reclining",
                    "reclines",
                    "swivel",
                    "ergonomic",
                }:
                    raw = {
                        "armrests": "Armrest",
                        "armrest": "Armrest",
                        "reclines": "Reclining",
                        "ergonomic": "Ergonomic",
                    }.get(
                        lowered,
                        raw.title() if lowered not in {"height adjustable", "lumbar support"} else lowered.title(),
                    )
            if (
                raw
                and raw.lower() not in {"with installation", "installation included"}
                or (spec.get("type") == "options" and raw)
            ):
                if raw.lower() == "with installation":
                    raw = "Included"
                elif raw.lower() == "without installation":
                    raw = "Not included"
                found = raw
                break
        if found:
            extracted.append(
                {
                    "key": spec["key"],
                    "name": spec["label"],
                    "value": found,
                    "suggested": False,
                    "source": "ai_extracted",
                }
            )
        elif spec.get("importance") in {"required", "recommended", "optional"}:
            suggested.append(
                {
                    "key": spec["key"],
                    "name": spec["label"],
                    "type": spec.get("type", "text"),
                    "options": spec.get("options", []),
                    "importance": spec.get("importance", "optional"),
                    "required": bool(spec.get("required", False)),
                    "hint": spec.get("hint"),
                    "suggested": True,
                }
            )
    return extracted, suggested


def _derive_title(text: str, category: dict[str, Any] | None, quantity: Any, unit: str | None) -> str:
    cleaned = re.sub(r"\s+", " ", text).strip()
    cleaned = re.sub(
        r"^(?:hi|hello|hey)[,!.\s]+|^(?:i|we)\s+(?:need|want|require|are looking for|would like to (?:buy|procure|purchase))(?:\s+to\s+(?:buy|procure|purchase))?\s+|^(?:need|require|looking for|procure|purchase|buy)\s+",
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    split = re.split(r"[,.;\n]|\s+(?:in|at|within|by|under|for|with|from)\s+", cleaned, maxsplit=1)[0].strip()
    split = re.sub(r"^(?:about|around|approx(?:imately)?)\s+", "", split, flags=re.IGNORECASE).strip(" -:")
    if len(split) < 4 or len(split.split()) > 12:
        if category and quantity:
            return f"{quantity} {unit or 'units'} — {category['name']}"[:120]
        if category:
            return category["name"]
        return (split or cleaned)[:90].strip().capitalize() or "New procurement requirement"
    title = split[0].upper() + split[1:]
    return title[:120]


def _fmt_num(value: float) -> str:
    return str(int(value)) if float(value).is_integer() else f"{value:g}"


def extract_requirement_rules(
    text: str,
    taxonomy: list[dict[str, Any]],
    *,
    category_hint: str | None = None,
    today: date | None = None,
) -> dict[str, Any]:
    """Return a JSON-serialisable RequirementExtraction document."""
    today = today or datetime.now(UTC).date()
    lower = text.lower()
    original = text.strip()

    budget = parse_budget(text)
    classified, cat_confidence, alternatives = _classify_category(text, taxonomy, category_hint)
    category = classified["category"] if classified else None
    default_unit = category.get("default_unit") if category else None
    qty = parse_quantity(text, default_unit)
    deadline = parse_deadline(text, today)
    location, other_cities = _find_location(text)

    specs_extracted: list[dict[str, Any]] = []
    specs_suggested: list[dict[str, Any]] = []
    if category:
        specs_extracted, specs_suggested = _extract_specs(text, category.get("spec_template") or [])

    missing: list[dict[str, Any]] = []
    questions: list[str] = []
    flags: list[dict[str, str]] = []
    assumptions: list[str] = []

    def add_missing(field: str, label: str, question: str, importance: str = "required") -> None:
        missing.append({"field": field, "label": label, "question": question, "importance": importance})
        questions.append(question)

    if not category:
        add_missing("category", "Category", "Which product or service category best fits your requirement?")
    if qty["quantity"] is None:
        add_missing("quantity", "Quantity", "How many units or how much quantity do you need?")
    if not location or not location.get("city"):
        add_missing(
            "location",
            "Delivery / service location",
            "Which city and state should the delivery or service be delivered to?",
        )
    if deadline["delivery_days"] is None:
        add_missing(
            "timeline",
            "Required delivery / completion date",
            "By when do you need delivery or completion? (e.g. within 15 days or a specific date)",
            "recommended",
        )
    if budget["raw"] is None:
        add_missing(
            "budget",
            "Budget range",
            "Do you have a budget range in mind? (optional, but helps vendors propose suitable options)",
            "optional",
        )
    if (
        qty["quantity"] is not None
        and qty.get("raw") is not None
        and category
        and not _UNIT_PATTERN.search(text.lower())
    ):
        add_missing(
            "unit",
            "Unit of measure",
            f"What unit of measure should quantity {qty['raw']} use (for example {default_unit or 'units'})?",
            "recommended",
        )

    for spec in specs_suggested:
        if spec["importance"] == "required":
            add_missing(
                f"spec:{spec['key']}",
                spec["name"],
                f"What {spec['name'].lower()} do you require? {spec.get('hint') or ''}".strip(),
            )

    quantity = qty["quantity"]
    delivery_days = deadline["delivery_days"]
    required_by = deadline["required_by_date"]

    if delivery_days is not None:
        if delivery_days <= 0:
            flags.append(
                {
                    "type": "impossible_deadline",
                    "severity": "error",
                    "message": "The requested completion date is not in the future.",
                }
            )
        elif delivery_days <= 2 and (quantity or 0) >= 500:
            flags.append(
                {
                    "type": "compressed_timeline",
                    "severity": "warning",
                    "message": f"Compressed timeline: {delivery_days} day(s) for {_fmt_num(quantity)} {qty['unit'] or 'units'}. Confirm vendors can realistically deliver.",
                }
            )
        elif delivery_days > 365:
            flags.append(
                {
                    "type": "long_timeline",
                    "severity": "warning",
                    "message": f"The timeline spans {delivery_days} days — confirm the date is correct.",
                }
            )
    if quantity is not None and quantity >= 100_000:
        flags.append(
            {
                "type": "large_quantity",
                "severity": "warning",
                "message": f"Unusually large quantity ({_fmt_num(quantity)}). Confirm the unit of measure and quantity.",
            }
        )
    if (
        budget["budget_min"] is not None
        and budget["budget_max"] is not None
        and budget["budget_min"] > budget["budget_max"]
    ):
        flags.append(
            {
                "type": "budget_range_inverted",
                "severity": "error",
                "message": "Budget minimum is greater than budget maximum.",
            }
        )
    if re.search(r"\b(urgent|asap|immediately|emergency)\b", lower) and delivery_days is None:
        flags.append(
            {
                "type": "urgent_without_timeline",
                "severity": "info",
                "message": "Marked urgent but no delivery timeline was detected — add a required-by date.",
            }
        )
    if qty.get("alternates"):
        alt = qty["alternates"][0]
        if alt["value"] != quantity:
            flags.append(
                {
                    "type": "multiple_quantities",
                    "severity": "info",
                    "message": f"Multiple quantities detected ({_fmt_num(quantity)} and {_fmt_num(alt['value'])}). Confirm which is the order quantity.",
                }
            )
    if other_cities:
        flags.append(
            {
                "type": "multiple_locations",
                "severity": "info",
                "message": f"Multiple locations detected ({location['city']} and {other_cities[0].title()}). Using the first as the primary delivery location.",
            }
        )
    if re.search(
        r"\b(recurring|monthly requirement|every month|weekly requirement|annual requirement|every week|every quarter)\b",
        lower,
    ):
        flags.append(
            {
                "type": "recurring_detected",
                "severity": "info",
                "message": "Recurring requirement language detected — you can mark this request as recurring.",
            }
        )

    procurement_kind = (
        category["procurement_kind"]
        if category
        else (
            "service"
            if re.search(r"\b(service|services|amc|maintenance|consulting|installation|contract)\b", lower)
            else "product"
        )
    )
    request_type = (
        "rfp"
        if procurement_kind == "service" or re.search(r"\b(proposal|proposals|rfp|contract|turnkey)\b", lower)
        else "rfq"
    )
    urgency = "urgent" if re.search(r"\b(urgent|asap|immediately|emergency)\b", lower) else "standard"

    # Confidence: evidence-weighted, transparent to the user.
    confidence = 0.25
    if category:
        confidence += 0.18 * cat_confidence / 0.95 + 0.07
    if quantity is not None:
        confidence += 0.15
    if location and location.get("city"):
        confidence += 0.12
    if delivery_days is not None:
        confidence += 0.1
    if qty.get("unit") and quantity is not None:
        confidence += 0.05
    if specs_extracted:
        confidence += min(0.1, 0.03 * len(specs_extracted))
    if budget["raw"]:
        confidence += 0.05
    confidence = round(min(0.95, confidence), 2)

    title = _derive_title(original, category, quantity, qty.get("unit"))
    if required_by and delivery_days is not None and delivery_days > 0:
        assumptions.append(f"Required-by date resolved to {required_by} ({delivery_days} days from today, UTC).")
    if qty.get("unit") and quantity is not None and not _UNIT_PATTERN.search(lower):
        assumptions.append(
            f"Unit of measure defaulted to '{qty['unit']}' from the selected category; confirm before publishing."
        )
    if budget["raw"]:
        assumptions.append("Budget was taken from the buyer's statement; it is not a market estimate.")

    return {
        "schema_version": SCHEMA_VERSION,
        "extraction_method": METHOD,
        "model": MODEL,
        "original_text": original,
        "title": title,
        "request_type": request_type,
        "procurement_kind": procurement_kind,
        "category_id": category["id"] if category else None,
        "category_slug": category["slug"] if category else None,
        "category_name": category["name"] if category else None,
        "category_alternatives": alternatives,
        "quantity": quantity,
        "unit": qty.get("unit"),
        "delivery_location": location or {"city": None, "state": None, "state_code": None},
        "delivery_days": delivery_days if delivery_days is not None and delivery_days > 0 else None,
        "required_by_date": required_by if delivery_days is not None and delivery_days > 0 else None,
        "budget_min": budget["budget_min"],
        "budget_max": budget["budget_max"],
        "budget_currency": "INR",
        "budget_visibility": "range" if budget["raw"] else "hidden",
        "specifications": specs_extracted,
        "suggested_specifications": specs_suggested,
        "missing_details": missing,
        "clarifying_questions": questions,
        "flags": flags,
        "assumptions": assumptions,
        "urgency": urgency,
        "recurring": any(f["type"] == "recurring_detected" for f in flags),
        "confidence": confidence,
        "confidence_label": "high" if confidence >= 0.75 else "medium" if confidence >= 0.5 else "low",
        "budget_estimate": None,
        "budget_estimate_note": (
            "No attributable market price source is connected. ONVORA does not estimate budgets or invent "
            "supplier prices; only a budget stated by the buyer is shown."
        ),
        "disclaimer": "AI-generated interpretation. Review and confirm every field before publishing.",
    }
