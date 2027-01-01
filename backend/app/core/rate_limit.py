"""In-process sliding-window rate limiter.

Suitable for the single-instance MVP. For horizontal scaling, swap the backing
store for Redis (same interface) — see docs/DECISIONS.md.
"""

from __future__ import annotations

import threading
import time
from collections import defaultdict, deque

from app.core.config import get_settings
from app.core.errors import RateLimitedError


class SlidingWindowLimiter:
    def __init__(self) -> None:
        self._events: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str, *, limit: int, window_seconds: int) -> None:
        if not get_settings().rate_limit_enabled:
            return
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            bucket = self._events[key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                retry_after = max(1, int(window_seconds - (now - bucket[0])))
                raise RateLimitedError(
                    "Too many requests. Please wait a moment and try again.",
                    details={"retry_after_seconds": retry_after},
                )
            bucket.append(now)
            # Opportunistic cleanup keeps memory bounded.
            if len(self._events) > 5000:
                for stale_key in [k for k, v in self._events.items() if not v]:
                    self._events.pop(stale_key, None)

    def reset(self) -> None:
        with self._lock:
            self._events.clear()


limiter = SlidingWindowLimiter()
