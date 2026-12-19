"""The Discover beat entries run at fixed UTC times (#99; prune from #95)."""

from celery.schedules import crontab
from django.conf import settings


def _entry(task):
    [entry] = [e for e in settings.CELERY_BEAT_SCHEDULE.values() if e["task"] == task]
    return entry["schedule"]


def test_the_daily_feed_runs_at_a_fixed_hour_in_utc():
    schedule = _entry("discover.generate_daily_feed")
    assert isinstance(schedule, crontab)
    assert schedule.hour == {3}
    assert schedule.minute == {15}
    assert settings.CELERY_TIMEZONE == "UTC"


def test_the_nightly_prune_and_the_news_runs_keep_their_times():
    assert _entry("discover.prune_old_cards") == crontab(hour=4, minute=50)
    news = [
        e["schedule"]
        for e in settings.CELERY_BEAT_SCHEDULE.values()
        if e["task"] == "discover.fetch_real_news_pipeline"
    ]
    assert sorted(s.hour.pop() for s in news) == [7, 19]
