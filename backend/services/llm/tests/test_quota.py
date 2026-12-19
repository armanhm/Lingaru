from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pytest
from django.core.cache import cache

from services.llm import quota
from services.llm.catalog import ModelSpec

NOW = datetime(2026, 12, 2, 12, 0, 30, tzinfo=timezone.utc)


@pytest.fixture(autouse=True)
def _clear_cache():
    cache.clear()
    yield
    cache.clear()


def make(**kw):
    return ModelSpec(id="m", provider="gemini", model="x", **kw)


def reserve(spec, now=NOW, tokens=10, priority="live"):
    return quota.try_reserve(spec, tokens=tokens, priority=priority, now=now)


def test_reserve_counts_and_blocks_at_rpm():
    spec = make(rpm=2)
    assert [reserve(spec), reserve(spec), reserve(spec)] == [True, True, False]
    assert quota.usage(spec, NOW)["minute_requests"] == 2
    assert reserve(spec, NOW + timedelta(minutes=1)) is True


def test_reserve_at_the_limit_gives_one_slot():
    spec = make(rpd=5)
    for _ in range(4):
        assert reserve(spec)
    assert [reserve(spec), reserve(spec)] == [True, False]
    assert quota.usage(spec, NOW)["day_requests"] == 5


def test_tokens_block_when_over_tpm():
    spec = make(tpm=16000)
    assert quota.fits(spec, 16001) is False
    assert quota.fits(spec, 16000) is True
    assert reserve(spec, tokens=10000)
    assert reserve(spec, tokens=7000) is False
    usage = quota.usage(spec, NOW)
    assert usage["minute_tokens"] == 10000
    assert usage["minute_requests"] == 1
    assert usage["day_requests"] == 1


def test_no_limits_never_block():
    spec = make()
    assert quota.fits(spec, 10**9)
    assert all(reserve(spec, tokens=10**6) for _ in range(50))


def test_background_keeps_the_reserve():
    spec = make(rpd=10)
    background = [reserve(spec, priority="background") for _ in range(8)]
    assert background == [True] * 7 + [False]
    assert [reserve(spec) for _ in range(4)] == [True, True, True, False]


def test_day_counter_resets_at_the_provider_day():
    spec = make(rpd=3, day_zone="America/Los_Angeles")
    before = datetime(2026, 12, 2, 7, 59, tzinfo=timezone.utc)
    after = datetime(2026, 12, 2, 8, 0, tzinfo=timezone.utc)
    assert [reserve(spec, before) for _ in range(4)] == [True, True, True, False]
    assert reserve(spec, after) is True


def test_settle_and_release():
    spec = make()
    assert reserve(spec, tokens=1000)
    quota.settle(spec, estimated=1000, actual=1400, now=NOW)
    assert quota.usage(spec, NOW)["minute_tokens"] == 1400
    quota.settle(spec, estimated=1400, actual=1000, now=NOW)
    assert quota.usage(spec, NOW)["minute_tokens"] == 1000
    quota.release(spec, tokens=1000, now=NOW)
    usage = quota.usage(spec, NOW)
    assert (usage["minute_tokens"], usage["minute_requests"], usage["day_requests"]) == (0, 0, 0)


def test_park_and_unpark():
    spec = make()
    until = NOW + timedelta(minutes=3)
    quota.park(spec, until=until, reason="timeout")
    assert quota.parked(spec, NOW) == (until, "timeout")
    assert quota.usage(spec, NOW)["parked"] == (until, "timeout")
    assert quota.parked(spec, until) is None


def test_park_keeps_the_later_until():
    spec = make()
    day_end = NOW + timedelta(hours=10)
    quota.park(spec, until=day_end, reason="day limit")
    quota.park(spec, until=NOW + timedelta(minutes=3), reason="timeout")
    assert quota.parked(spec, NOW) == (day_end, "day limit")
    later = day_end + timedelta(hours=1)
    quota.park(spec, until=later, reason="refused")
    assert quota.parked(spec, NOW) == (later, "refused")


def test_park_ignores_the_real_clock():
    spec = make()
    old = datetime(2020, 1, 1, tzinfo=timezone.utc)
    until = old + timedelta(minutes=3)
    with patch.object(cache, "set", wraps=cache.set) as spy:
        quota.park(spec, until=until, reason="timeout")
    assert spy.call_args.args[2] == quota.PARK_TTL
    assert quota.parked(spec, old) == (until, "timeout")
    assert quota.parked(spec, until + timedelta(seconds=1)) is None


def test_ttl_is_reapplied_after_incr_and_decr():
    spec = make()
    with patch.object(cache, "touch", wraps=cache.touch) as spy:
        assert reserve(spec)
        quota.release(spec, tokens=10, now=NOW)
    assert spy.call_count >= 6


def test_bad_outputs_demote_for_the_day():
    spec = make()
    assert [quota.note_bad_output(spec, "light", NOW) for _ in range(4)] == [
        False,
        False,
        True,
        False,
    ]
    assert quota.demoted(spec, "light", NOW) is True
    assert quota.demoted(spec, "chat", NOW) is False
    assert quota.usage(spec, NOW)["demoted_jobs"] == ["light"]
    assert quota.demoted(spec, "light", NOW + timedelta(days=1)) is False


def test_unclear_quota_count_and_reset():
    spec = make()
    assert [quota.note_unclear_quota(spec, NOW) for _ in range(3)] == [1, 2, 3]
    quota.note_success(spec)
    assert quota.note_unclear_quota(spec, NOW) == 1


def test_unclear_quota_starts_at_zero_on_a_new_provider_day():
    spec = make()
    assert [quota.note_unclear_quota(spec, NOW) for _ in range(2)] == [1, 2]
    assert quota.note_unclear_quota(spec, NOW + timedelta(days=1)) == 1
    quota.note_success(spec)
    assert quota.note_unclear_quota(spec, NOW + timedelta(days=1)) == 1


def test_a_short_park_racing_a_day_park_never_replaces_it():
    """Two parks at the same moment both read "no park" before either writes."""
    spec = make(day_zone="America/Los_Angeles")
    day_end = datetime(2026, 12, 3, 8, 0, tzinfo=timezone.utc)  # Pacific midnight
    with patch.object(cache, "get", return_value=None):  # every read is stale
        quota.park(spec, until=day_end, reason="day limit")
        quota.park(spec, until=NOW + timedelta(minutes=3), reason="timeout")
    assert quota.parked(spec, NOW) == (day_end, "day limit")


def test_a_short_park_still_shows_while_no_day_park_is_set():
    spec = make(day_zone="America/Los_Angeles")
    until = NOW + timedelta(seconds=60)
    quota.park(spec, until=until, reason="rate limit")
    assert quota.parked(spec, NOW) == (until, "rate limit")
    assert quota.parked(spec, until) is None


class _BrokenCache:
    """Every call fails as a Redis outage would."""

    def __getattr__(self, name):
        def fail(*args, **kwargs):
            raise ConnectionError("cache down")

        return fail


def test_a_cache_outage_fails_open(caplog, monkeypatch):
    monkeypatch.setattr(quota, "_cache_down", False)
    spec = make(rpm=1, rpd=1)
    with patch.object(quota, "cache", _BrokenCache()):
        assert reserve(spec) is True
        assert reserve(spec) is True  # nothing is counted, nothing blocks
        assert quota.parked(spec, NOW) is None
        assert quota.demoted(spec, "chat", NOW) is False
        assert quota.note_bad_output(spec, "chat", NOW) is False
        assert quota.note_unclear_quota(spec, NOW) == 0
        quota.park(spec, until=NOW + timedelta(minutes=3), reason="timeout")
        quota.settle(spec, estimated=10, actual=20, now=NOW)
        quota.release(spec, tokens=10, now=NOW)
        quota.note_success(spec)
    down = [r for r in caplog.records if "cache" in r.getMessage().lower()]
    assert len(down) == 1  # logged once per outage, with the error type only
    assert "ConnectionError" in down[0].getMessage()
    assert reserve(spec) is True  # the cache is back: counting again
    assert reserve(spec) is False
    assert any("back" in r.getMessage() for r in caplog.records)
