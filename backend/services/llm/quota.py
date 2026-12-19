"""Per-model request and token counters plus health marks, kept in the cache.

Increments go through cache.add + cache.incr/decr so they stay atomic on Redis,
which web and Celery share.

When the cache is down the pool fails open: nothing is counted or parked and
every model looks free, so learners still get answers (spec FR-8f).
"""

import functools
import logging
import math
from datetime import datetime, time, timezone
from zoneinfo import ZoneInfo

from django.conf import settings
from django.core.cache import cache

from services.llm.catalog import JOBS, ModelSpec, day_key, next_day_start

try:
    from redis.exceptions import RedisError
except ImportError:  # pragma: no cover - redis is in requirements.txt
    RedisError = OSError

logger = logging.getLogger(__name__)

# What a cache outage raises: Redis errors, and OSError for a file cache.
CACHE_ERRORS = (RedisError, OSError)

PREFIX = "aipool:v1:"
MINUTE_TTL = 120
DEFAULT_BAD_OUTPUT_LIMIT = 3
PARK_TTL = 2 * 24 * 3600  # parked() decides by the stored until; this only bounds cleanup


_cache_down = False


def _fail_open(default):
    """On a cache error, return default instead of raising; log once per outage."""

    def wrap(func):
        @functools.wraps(func)
        def guarded(*args, **kwargs):
            global _cache_down
            try:
                result = func(*args, **kwargs)
            except CACHE_ERRORS as exc:
                if not _cache_down:
                    _cache_down = True
                    logger.error(
                        "AI pool: cache unavailable (%s), sending without counting",
                        type(exc).__name__,
                    )
                return default
            if _cache_down:
                _cache_down = False
                logger.warning("AI pool: cache is back, counting again")
            return result

        return guarded

    return wrap


def _minute(now: datetime) -> str:
    return now.astimezone(timezone.utc).strftime("%Y%m%d%H%M")


def _day_ttl(spec: ModelSpec, now: datetime) -> int:
    return max(1, int((next_day_start(spec, now) - now).total_seconds()) + 3600)


def _mkey(spec: ModelSpec, kind: str, now: datetime) -> str:
    return f"{PREFIX}{spec.id}:min:{_minute(now)}:{kind}"


def _dkey(spec: ModelSpec, kind: str, now: datetime) -> str:
    return f"{PREFIX}{spec.id}:day:{day_key(spec, now)}:{kind}"


def _incr(key: str, amount: int, ttl: int) -> int:
    cache.add(key, 0, ttl)
    try:
        value = cache.incr(key, amount)
    except ValueError:  # expired between add and incr
        cache.add(key, 0, ttl)
        value = cache.incr(key, amount)
    cache.touch(key, ttl)  # a key recreated by INCR must never live without expiry
    return value


def _decr(key: str, amount: int, ttl: int) -> None:
    try:
        cache.decr(key, amount)
    except ValueError:
        return
    cache.touch(key, ttl)


def _get(key: str) -> int:
    return cache.get(key, 0) or 0


def fits(spec: ModelSpec, tokens: int) -> bool:
    return spec.tpm is None or tokens <= spec.tpm


def _day_cap(spec: ModelSpec, priority: str) -> int | None:
    if spec.rpd is None:
        return None
    if priority == "background":
        reserve = settings.AI_POOL_BACKGROUND_RESERVE
        return math.floor(spec.rpd * (1 - reserve) + 1e-9)
    return spec.rpd


@_fail_open(True)
def try_reserve(spec: ModelSpec, *, tokens: int, priority: str, now: datetime) -> bool:
    day_ttl = _day_ttl(spec, now)
    day_req = _dkey(spec, "requests", now)
    min_req = _mkey(spec, "requests", now)
    min_tok = _mkey(spec, "tokens", now)

    cap = _day_cap(spec, priority)
    if _incr(day_req, 1, day_ttl) > (cap if cap is not None else math.inf):
        _decr(day_req, 1, day_ttl)
        return False
    if _incr(min_req, 1, MINUTE_TTL) > (spec.rpm if spec.rpm is not None else math.inf):
        _decr(min_req, 1, MINUTE_TTL)
        _decr(day_req, 1, day_ttl)
        return False
    if _incr(min_tok, tokens, MINUTE_TTL) > (spec.tpm if spec.tpm is not None else math.inf):
        _decr(min_tok, tokens, MINUTE_TTL)
        _decr(min_req, 1, MINUTE_TTL)
        _decr(day_req, 1, day_ttl)
        return False
    return True


@_fail_open(None)
def settle(spec: ModelSpec, *, estimated: int, actual: int, now: datetime) -> None:
    delta = actual - estimated
    if delta > 0:
        _incr(_mkey(spec, "tokens", now), delta, MINUTE_TTL)
    elif delta < 0:
        _decr(_mkey(spec, "tokens", now), -delta, MINUTE_TTL)


@_fail_open(None)
def release(spec: ModelSpec, *, tokens: int, now: datetime) -> None:
    _decr(_dkey(spec, "requests", now), 1, _day_ttl(spec, now))
    _decr(_mkey(spec, "requests", now), 1, MINUTE_TTL)
    _decr(_mkey(spec, "tokens", now), tokens, MINUTE_TTL)


def _parked_key(spec: ModelSpec, slot: str) -> str:
    # The day slot keeps the key every park used before the slots.
    return f"{PREFIX}{spec.id}:parked" if slot == "day" else f"{PREFIX}{spec.id}:parked:{slot}"


def _park_slot(spec: ModelSpec, until: datetime) -> str:
    """The day slot for a park that ends as the model's day starts, else short.

    The cache has no atomic "keep the later value", so the two kinds live
    under their own keys: a short park written at the same moment as a
    day-long one can never replace it.
    """
    local = until.astimezone(ZoneInfo(spec.day_zone))
    return "day" if local.time() == time.min else "short"


@_fail_open(None)
def park(spec: ModelSpec, *, until: datetime, reason: str) -> None:
    """Park a model until a time; a later park already in place stays."""
    key = _parked_key(spec, _park_slot(spec, until))
    current = cache.get(key)
    if current and current[0] >= until:
        return
    cache.set(key, (until, reason), PARK_TTL)


@_fail_open(None)
def parked(spec: ModelSpec, now: datetime) -> tuple[datetime, str] | None:
    """The latest park still running, or None."""
    values = cache.get_many([_parked_key(spec, "day"), _parked_key(spec, "short")]).values()
    running = [value for value in values if value and value[0] > now]
    return max(running, key=lambda value: value[0]) if running else None


def _unclear_key(spec: ModelSpec, day: str) -> str:
    return f"{PREFIX}{spec.id}:unclear:{day}"


def _unclear_day_key(spec: ModelSpec) -> str:
    return f"{PREFIX}{spec.id}:unclear-day"


@_fail_open(0)
def note_unclear_quota(spec: ModelSpec, now: datetime) -> int:
    ttl = _day_ttl(spec, now)
    day = day_key(spec, now)
    cache.set(_unclear_day_key(spec), day, ttl)
    return _incr(_unclear_key(spec, day), 1, ttl)


@_fail_open(None)
def note_success(spec: ModelSpec) -> None:
    day = cache.get(_unclear_day_key(spec))
    if day:
        cache.delete(_unclear_key(spec, day))


def _bad_key(spec: ModelSpec, job: str, now: datetime) -> str:
    return _dkey(spec, f"bad:{job}", now)


@_fail_open(False)
def note_bad_output(spec: ModelSpec, job: str, now: datetime) -> bool:
    count = _incr(_bad_key(spec, job, now), 1, _day_ttl(spec, now))
    return count == DEFAULT_BAD_OUTPUT_LIMIT


@_fail_open(False)
def demoted(spec: ModelSpec, job: str, now: datetime) -> bool:
    return _get(_bad_key(spec, job, now)) >= DEFAULT_BAD_OUTPUT_LIMIT


def usage(spec: ModelSpec, now: datetime) -> dict:
    return {
        "minute_requests": _get(_mkey(spec, "requests", now)),
        "minute_tokens": _get(_mkey(spec, "tokens", now)),
        "day_requests": _get(_dkey(spec, "requests", now)),
        "parked": parked(spec, now),
        "demoted_jobs": [job for job in JOBS if demoted(spec, job, now)],
    }
