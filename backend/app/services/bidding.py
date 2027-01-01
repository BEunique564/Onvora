"""Deterministic bidding and negotiation intelligence.

Every figure is computed exclusively from quotations received on the buyer's
own request and the buyer's own budget reference. This is intentionally not a
market-price estimate and never calls an LLM, so it cannot invent numbers.
"""

from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.clock import utcnow
from app.models.enums import CounterOfferStatus, RequestStatus
from app.models.quotation import CounterOffer, Negotiation, NegotiationMessage, Quotation
from app.models.request import ProcurementRequest

ACTIVE_QUOTE_STATUSES = {"submitted", "revised", "clarification_requested"}
TWOPLACES = Decimal("0.01")


def _money(value: Decimal | float | int | str | None) -> float | None:
    if value is None:
        return None
    return float(Decimal(str(value)).quantize(TWOPLACES, rounding=ROUND_HALF_UP))


def _dec(value: Decimal | float | int | str | None) -> Decimal:
    return Decimal(str(value)) if value is not None else Decimal("0")


def build_bid_insights(db: Session, request: ProcurementRequest) -> dict[str, Any]:
    quotes = list(db.execute(select(Quotation).where(Quotation.request_id == request.id)).scalars())
    active = [q for q in quotes if q.status.value in ACTIVE_QUOTE_STATUSES]
    totals = [_dec(q.total_amount) for q in active]

    lowest = min(totals) if totals else None
    highest = max(totals) if totals else None
    average = (sum(totals, Decimal("0")) / len(totals)).quantize(TWOPLACES, rounding=ROUND_HALF_UP) if totals else None
    spread = (highest - lowest) if totals and len(totals) > 1 and lowest is not None and highest is not None else None
    negotiation_room = (average - lowest) if average is not None and lowest is not None and len(totals) > 1 else None

    messages_count = int(
        db.execute(
            select(func.count(NegotiationMessage.id))
            .join(Negotiation, Negotiation.id == NegotiationMessage.negotiation_id)
            .where(Negotiation.request_id == request.id)
        ).scalar_one()
    )
    open_counter_offers = int(
        db.execute(
            select(func.count(CounterOffer.id))
            .join(Negotiation, Negotiation.id == CounterOffer.negotiation_id)
            .where(Negotiation.request_id == request.id, CounterOffer.status == CounterOfferStatus.PENDING)
        ).scalar_one()
    )

    budget_reference = _dec(request.budget_max) if request.budget_max is not None else None
    within_budget = (lowest <= budget_reference) if lowest is not None and budget_reference is not None else None

    signals: list[dict[str, str]] = []
    active_count = len(active)
    if active_count == 0:
        signals.append(
            {
                "code": "no_bids_yet",
                "severity": "high",
                "title": "No active bids yet",
                "message": "Invite matched vendors or keep the requirement open until the deadline to start receiving quotations.",
            }
        )
    elif active_count == 1:
        signals.append(
            {
                "code": "single_bid",
                "severity": "medium",
                "title": "Only one active bid",
                "message": "A single bid gives no competitive reference on this request. Invite more matched suppliers or negotiate directly in the quotation thread.",
            }
        )
    if spread is not None and lowest is not None and lowest > 0:
        spread_pct = (spread / lowest * Decimal("100")).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
        if spread_pct >= Decimal("5"):
            signals.append(
                {
                    "code": "negotiation_room",
                    "severity": "info",
                    "title": f"{spread_pct}% spread across active bids",
                    "message": f"Received bids range from ₹{_money(lowest):,.2f} to ₹{_money(highest):,.2f}. The gap between the average and lowest bid is a data-backed starting point for a counter-offer.",
                }
            )
    if budget_reference is not None and lowest is not None:
        if lowest <= budget_reference:
            signals.append(
                {
                    "code": "within_budget",
                    "severity": "low",
                    "title": "Lowest bid is within your budget reference",
                    "message": f"The lowest active bid is at or below your budget reference of ₹{_money(budget_reference):,.2f}.",
                }
            )
        else:
            signals.append(
                {
                    "code": "above_budget",
                    "severity": "high",
                    "title": "All received bids are above your budget reference",
                    "message": f"The lowest active bid is above your budget reference of ₹{_money(budget_reference):,.2f}. Consider negotiating or inviting more suppliers.",
                }
            )
    if open_counter_offers > 0:
        signals.append(
            {
                "code": "counter_offers_pending",
                "severity": "info",
                "title": f"{open_counter_offers} counter-offer{'s' if open_counter_offers != 1 else ''} awaiting a response",
                "message": "Open the quotation thread to respond so the vendor can revise or accept.",
            }
        )
    if request.status == RequestStatus.OPEN and request.quotation_deadline is not None:
        hours_left = (request.quotation_deadline - utcnow()).total_seconds() / 3600
        if 0 < hours_left <= 48:
            signals.append(
                {
                    "code": "deadline_soon",
                    "severity": "medium",
                    "title": "Quotation deadline is within 48 hours",
                    "message": "Invite any remaining matched suppliers now or close bidding when you are ready to review.",
                }
            )

    if active_count == 0:
        action = {
            "code": "invite_vendors",
            "label": "Invite matched suppliers",
            "description": "No bids to compare yet. Send direct invitations to the strongest matches to start receiving offers.",
        }
    elif active_count == 1:
        action = {
            "code": "review_single_bid",
            "label": "Review the single bid and negotiate",
            "description": "Check compliance and delivery terms, then use the clarification or counter-offer thread for better terms.",
        }
    else:
        action = {
            "code": "negotiate_with_insights",
            "label": "Negotiate using the received-bid range",
            "description": "Use the lowest received bid as a target reference and the average-to-lowest gap as your negotiation room. Review compliance and delivery before awarding.",
        }

    return {
        "request_id": str(request.id),
        "currency": request.currency or "INR",
        "quotation_count": len(quotes),
        "active_count": active_count,
        "withdrawn_count": sum(1 for q in quotes if q.status.value == "withdrawn"),
        "lowest_total": _money(lowest),
        "highest_total": _money(highest),
        "average_total": _money(average),
        "spread_amount": _money(spread) if spread is not None else (0.0 if totals else None),
        "negotiation_room": _money(negotiation_room) if negotiation_room is not None else (0.0 if len(totals) > 1 else None),
        "target_total": _money(lowest),
        "target_basis": "lowest_received_bid" if lowest is not None else None,
        "budget_reference": _money(budget_reference),
        "lowest_within_budget": within_budget,
        "messages_count": messages_count,
        "open_counter_offers": open_counter_offers,
        "signals": signals,
        "recommended_action": action,
        "generated_at": utcnow().isoformat(),
        "disclaimer": (
            "Computed only from quotations received on this request and your own budget reference. "
            "It is negotiation decision support, not a market price estimate or a guarantee of savings."
        ),
    }
