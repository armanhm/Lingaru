"""Per-model request and token counters plus health marks, kept in the cache.

Increments go through cache.add + cache.incr/decr so they stay atomic on Redis,
which web and Celery share.
"""

import math
from datetime import datetime, timezone

from django.conf import settings
from django.core.cache import cache

from services.llm.catalog import JOBS, ModelSpec, day_key, next_day_start

PREFIX = "aipool:v1:"
MINUTE_TTL = 120
DEFAULT_BAD_OUTPUT_LIMIT = 3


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
        return cache.incr(key, amount)
    except ValueError:  # expired between add and incr
        cache.add(key, 0, ttl)
        return cache.incr(key, amount)


def _decr(key: str, amount: int) -> None:
    try:
        cache.decr(key, amount)
    except ValueError:
        pass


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


def try_reserve(spec: ModelSpec, *, tokens: int, priority: str, now: datetime) -> bool:
    day_ttl = _day_ttl(spec, now)
    day_req = _dkey(spec, "requests", now)
    min_req = _mkey(spec, "requests", now)
    min_tok = _mkey(spec, "tokens", now)

    cap = _day_cap(spec, priority)
    if _incr(day_req, 1, day_ttl) > (cap if cap is not None else math.inf):
        _decr(day_req, 1)
        return False
    if _incr(min_req, 1, MINUTE_TTL) > (spec.rpm if spec.rpm is not None else math.inf):
        _decr(min_req, 1)
        _decr(day_req, 1)
        return False
    if _incr(min_tok, tokens, MINUTE_TTL) > (spec.tpm if spec.tpm is not None else math.inf):
        _decr(min_tok, tokens)
        _decr(min_req, 1)
        _decr(day_req, 1)
        return False
    return True


def settle(spec: ModelSpec, *, estimated: int, actual: int, now: datetime) -> None:
    delta = actual - estimated
    if delta > 0:
        _incr(_mkey(spec, "tokens", now), delta, MINUTE_TTL)
    elif delta < 0:
        _decr(_mkey(spec, "tokens", now), -delta)


def release(spec: ModelSpec, *, tokens: int, now: datetime) -> None:
    _decr(_dkey(spec, "requests", now), 1)
    _decr(_mkey(spec, "requests", now), 1)
    _decr(_mkey(spec, "tokens", now), tokens)


def _parked_key(spec: ModelSpec) -> str:
    return f"{PREFIX}{spec.id}:parked"


def park(spec: ModelSpec, *, until: datetime, reason: str) -> None:
    ttl = max(1, int((until - datetime.now(timezone.utc)).total_seconds()) + 1)
    cache.set(_parked_key(spec), (until, reason), ttl)


def parked(spec: ModelSpec, now: datetime) -> tuple[datetime, str] | None:
    value = cache.get(_parked_key(spec))
    if not value or value[0] <= now:
        return None
    return value


def _unclear_key(spec: ModelSpec) -> str:
    return f"{PREFIX}{spec.id}:unclear"


def note_unclear_quota(spec: ModelSpec, now: datetime) -> int:
    return _incr(_unclear_key(spec), 1, _day_ttl(spec, now))


def note_success(spec: ModelSpec) -> None:
    cache.delete(_unclear_key(spec))


def _bad_key(spec: ModelSpec, job: str, now: datetime) -> str:
    return _dkey(spec, f"bad:{job}", now)


def note_bad_output(spec: ModelSpec, job: str, now: datetime) -> bool:
    count = _incr(_bad_key(spec, job, now), 1, _day_ttl(spec, now))
    return count >= DEFAULT_BAD_OUTPUT_LIMIT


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
