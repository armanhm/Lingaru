"""The retention prunes are scheduled, registered and runnable by hand (issue #95)."""

from datetime import timedelta
from io import StringIO

import pytest
from celery import current_app
from django.conf import settings
from django.core.management import call_command
from django.utils import timezone

from apps.discover.models import DiscoverCard

PRUNE_TASKS = {
    "discover.prune_old_cards",
    "memory.prune_extraction_logs",
    "media.prune_pronunciation_audio",
    "media.prune_tts_cache",
}


def test_every_prune_is_in_the_beat_schedule():
    scheduled = {entry["task"] for entry in settings.CELERY_BEAT_SCHEDULE.values()}
    assert PRUNE_TASKS <= scheduled


def test_every_scheduled_task_is_registered():
    current_app.loader.import_default_modules()
    for entry in settings.CELERY_BEAT_SCHEDULE.values():
        assert entry["task"] in current_app.tasks, entry["task"]


@pytest.mark.parametrize(
    "name",
    [
        "RETENTION_BATCH_SIZE",
        "RETENTION_DISCOVER_CARD_DAYS",
        "RETENTION_MEMORY_LOG_DAYS",
        "RETENTION_PRONUNCIATION_AUDIO_DAYS",
        "RETENTION_TTS_UNUSED_DAYS",
    ],
)
def test_retention_settings_are_whole_numbers(name):
    assert isinstance(getattr(settings, name), int)


@pytest.mark.django_db
def test_the_tasks_return_their_counts(settings):
    settings.RETENTION_DISCOVER_CARD_DAYS = 30
    DiscoverCard.objects.create(
        type="word", title="Old", expires_at=timezone.now() - timedelta(days=40)
    )
    current_app.loader.import_default_modules()

    results = {name: current_app.tasks[name].delay().get() for name in sorted(PRUNE_TASKS)}

    assert results == {
        "discover.prune_old_cards": 1,
        "media.prune_pronunciation_audio": 0,
        "media.prune_tts_cache": 0,
        "memory.prune_extraction_logs": 0,
    }


@pytest.mark.django_db
def test_the_command_dry_run_reports_and_keeps_everything(settings):
    settings.RETENTION_DISCOVER_CARD_DAYS = 30
    DiscoverCard.objects.create(
        type="word", title="Old", expires_at=timezone.now() - timedelta(days=40)
    )
    out = StringIO()

    call_command("prune_retention", "--dry-run", stdout=out)

    assert "discover_cards: 1 would be pruned" in out.getvalue()
    assert DiscoverCard.objects.count() == 1


@pytest.mark.django_db
def test_the_command_prunes_and_can_run_one_area(settings):
    settings.RETENTION_DISCOVER_CARD_DAYS = 30
    DiscoverCard.objects.create(
        type="word", title="Old", expires_at=timezone.now() - timedelta(days=40)
    )
    out = StringIO()

    call_command("prune_retention", "--only", "discover_cards", stdout=out)

    assert out.getvalue().strip() == "discover_cards: 1 pruned"
    assert DiscoverCard.objects.count() == 0
