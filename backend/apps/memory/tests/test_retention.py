"""Nightly prune of old memory extraction logs (issue #95)."""

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.memory.models import MemoryExtractionLog, MemoryNote
from apps.memory.retention import prune_extraction_logs
from tests.factories import UserFactory


def _log(user, days_old, *, extracted=False, note=None):
    log = MemoryExtractionLog.objects.create(user=user, extracted=extracted, note=note)
    MemoryExtractionLog.objects.filter(pk=log.pk).update(
        created_at=timezone.now() - timedelta(days=days_old)
    )
    return log


@pytest.fixture
def retention(settings):
    settings.RETENTION_MEMORY_LOG_DAYS = 30
    settings.RETENTION_BATCH_SIZE = 2
    return settings


@pytest.mark.django_db
def test_old_misses_go_and_recent_ones_stay(retention):
    user = UserFactory()
    for _ in range(3):
        _log(user, 31)
    recent = _log(user, 2)

    assert prune_extraction_logs() == 3
    assert list(MemoryExtractionLog.objects.values_list("pk", flat=True)) == [recent.pk]


@pytest.mark.django_db
def test_the_log_of_a_saved_note_stays_until_the_note_is_gone(retention):
    user = UserFactory()
    note = MemoryNote.objects.create(user=user, content="Likes cycling")
    kept = _log(user, 90, extracted=True, note=note)
    orphan = _log(user, 90, extracted=True, note=None)

    assert prune_extraction_logs() == 1
    assert MemoryExtractionLog.objects.filter(pk=kept.pk).exists()
    assert not MemoryExtractionLog.objects.filter(pk=orphan.pk).exists()


@pytest.mark.django_db
def test_dry_run_and_zero_days(retention):
    _log(UserFactory(), 31)

    assert prune_extraction_logs(dry_run=True) == 1
    retention.RETENTION_MEMORY_LOG_DAYS = 0
    assert prune_extraction_logs() == 0
    assert MemoryExtractionLog.objects.count() == 1
