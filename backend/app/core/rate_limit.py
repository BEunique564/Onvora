"""Sliding-window rate limiter with optional Redis backend for horizontal scaling.

When ``REDIS_URL`` is configured, counters live in Redis and are updated with a
single atomic Lua script, so every API replica shares the same limits. If Redis
is not configured (or temporarily unreachable) the limiter transparently falls
back to the bounded in-process store, keeping the API available.
"""

from __future__ import annotations

import hashlib
import logging
import threading
import time
from collections import defaultdict, deque
from typing import Any

from app.core.config import get_settings
from app.core.errors import RateLimitedError

logger = logging.getLogger("onvora.rate_limit")

# KEYS[1]=bucket key, ARGV=(now_ms, window_ms, limit, member)
_REDIS_LUA = """
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
local count = redis.call('ZCARD', key)
if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retry = math.ceil(window / 1000)
  if oldest[2] then
    retry = math.max(1, math.ceil((tonumber(oldest[2]) + window - now) / 1000))
  end
  return {0, retry}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window + 1000)
return {1, 0}
"""


class SlidingWindowLimiter:
    def __init__(self) -> None:
        self._events: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()
        self._redis_client: Any | None = None
        self._redis_script: Any | None = None
        self._redis_checked_url: str | None = None
        self._redis_warned = False

    # ------------------------------------------------------------------ Redis backend
    def _get_redis(self, redis_url: str) -> Any | None:
        if self._redis_checked_url == redis_url:
            return self._redis_client
        self._redis_checked_url = redis_url
        self._redis_client = None
        self._redis_script = None
        try:
            import redis  # type: ignore[import-not-found]

            client = redis.Redis.from_url(
                redis_url,
                socket_timeout=1.0,
                socket_connect_timeout=1.0,
                decode_responses=True,
            )
            client.ping()
            self._redis_client = client
            self._redis_script = client.register_script(_REDIS_LUA)
            logger.info("rate_limit.backend=redis")
        except Exception as exc:  # pragma: no cover - depends on optional Redis
            if not self._redis_warned:
                logger.warning("rate_limit.redis_unavailable fallback=memory reason=%s", type(exc).__name__)
                self._redis_warned = True
        return self._redis_client

    def _redis_check(self, client: Any, script: Any, key: str, *, limit: int, window_seconds: int) -> None:
        now_ms = int(time.time() * 1000)
        digest = hashlib.sha256(key.encode("utf-8")).hexdigest()
        redis_key = f"onvora:rl:{digest}"
        member = f"{now_ms}:{threading.get_ident()}"
        allowed, retry_after = script(keys=[redis_key], args=[now_ms, window_seconds * 1000, limit, member])
        if not int(allowed):
            raise RateLimitedError(
                "Too many requests. Please wait a moment and try again.",
                details={"retry_after_seconds": max(1, int(retry_after)), "backend": "redis"},
            )

    # ------------------------------------------------------------------ in-process backend
    def _memory_check(self, key: str, *, limit: int, window_seconds: int) -> None:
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

    def check(self, key: str, *, limit: int, window_seconds: int) -> None:
        settings = get_settings()
        if not settings.rate_limit_enabled:
            return
        if settings.redis_url:
            client = self._get_redis(settings.redis_url)
            if client is not None and self._redis_script is not None:
                try:
                    self._redis_check(client, self._redis_script, key, limit=limit, window_seconds=window_seconds)
                    return
                except RateLimitedError:
                    raise
                except Exception as exc:  # pragma: no cover - Redis outage fallback
                    if not self._redis_warned:
                        logger.warning("rate_limit.redis_error fallback=memory reason=%s", type(exc).__name__)
                        self._redis_warned = True
        self._memory_check(key, limit=limit, window_seconds=window_seconds)

    def reset(self) -> None:
        with self._lock:
            self._events.clear()

    @property
    def backend(self) -> str:
        settings = get_settings()
        if settings.redis_url and self._redis_client is not None:
            return "redis"
        return "memory"


limiter = SlidingWindowLimiter()
