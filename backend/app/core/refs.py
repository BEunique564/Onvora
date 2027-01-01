"""Human-friendly business reference numbers (non-sequential to avoid enumeration)."""

from __future__ import annotations

import secrets

_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O or 1/I


def generate_reference(prefix: str, length: int = 8) -> str:
    token = "".join(secrets.choice(_ALPHABET) for _ in range(length))
    return f"{prefix}-{token}"
