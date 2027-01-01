"""Category taxonomy helpers shared by matching, AI and serializers."""

from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.data.categories import category_seed_with_kind
from app.models.core import Category


def taxonomy_items(db: Session) -> list[dict[str, Any]]:
    """Active DB categories enriched with seed keywords for the rules engine."""
    categories = list(
        db.execute(select(Category).where(Category.is_active.is_(True)).order_by(Category.sort_order.asc())).scalars()
    )
    seed_by_slug = {item["slug"]: item for item in category_seed_with_kind()}
    items: list[dict[str, Any]] = []
    for category in categories:
        seed = seed_by_slug.get(category.slug, {})
        items.append(
            {
                "id": str(category.id),
                "slug": category.slug,
                "name": category.name,
                "default_unit": category.default_unit or seed.get("default_unit"),
                "spec_template": category.spec_template or seed.get("spec_template", []),
                "keywords": seed.get("keywords", []),
                "procurement_kind": seed.get("procurement_kind", "product"),
            }
        )
    return items


def public_spec_template(category: Category) -> list[dict[str, Any]]:
    """Spec template without regex patterns (safe to send to the browser)."""
    template = category.spec_template or []
    cleaned: list[dict[str, Any]] = []
    for item in template:
        cleaned.append(
            {
                "key": item.get("key"),
                "label": item.get("label"),
                "type": item.get("type", "text"),
                "options": item.get("options", []),
                "required": bool(item.get("required", False)),
                "importance": item.get("importance", "optional"),
                "hint": item.get("hint"),
            }
        )
    return cleaned
