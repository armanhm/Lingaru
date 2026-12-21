"""Nightly prune of pronunciation recordings and unused TTS clips (issue #95).

Rows go first, then their files.
"""

import logging
from unittest.mock import patch
from datetime import timedelta

import pytest
from django.utils import timezone

from apps.media.models import AudioClip, PronunciationAttempt
from apps.media.retention import prune_pronunciation_audio, prune_tts_cache
from tests.factories import UserFactory


@pytest.fixture
def media(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    settings.RETENTION_PRONUNCIATION_AUDIO_DAYS = 30
    settings.RETENTION_TTS_UNUSED_DAYS = 90
    settings.RETENTION_BATCH_SIZE = 2
    return tmp_path


def _file(root, name):
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"audio")
    return path


def _attempt(root, user, name, days_old):
    _file(root, name)
    attempt = PronunciationAttempt.objects.create(
        user=user, expected_text="Bonjour", audio_file=name
    )
    PronunciationAttempt.objects.filter(pk=attempt.pk).update(
        created_at=timezone.now() - timedelta(days=days_old)
    )
    return attempt


def _clip(root, text, name, days_unused):
    _file(root, name)
    clip = AudioClip.objects.create(
        text_content=text, audio_file=name, language="fr", provider="gtts"
    )
    AudioClip.objects.filter(pk=clip.pk).update(
        last_used_at=timezone.now() - timedelta(days=days_unused)
    )
    return clip


@pytest.mark.django_db
class TestPronunciationAudio:
    def test_old_recordings_lose_their_file_but_keep_the_score(self, media):
        user = UserFactory()
        old = [_attempt(media, user, f"pronunciation/old{i}.webm", 31) for i in range(3)]
        recent = _attempt(media, user, "pronunciation/new.webm", 3)

        assert prune_pronunciation_audio() == 3

        for attempt in old:
            attempt.refresh_from_db()
            assert attempt.audio_file.name == ""
        assert sorted(p.name for p in (media / "pronunciation").iterdir()) == ["new.webm"]
        recent.refresh_from_db()
        assert recent.audio_file.name == "pronunciation/new.webm"
        assert PronunciationAttempt.objects.count() == 4

    def test_a_file_already_gone_is_not_an_error(self, media):
        attempt = _attempt(media, UserFactory(), "pronunciation/x.webm", 40)
        (media / "pronunciation/x.webm").unlink()

        assert prune_pronunciation_audio() == 1
        attempt.refresh_from_db()
        assert attempt.audio_file.name == ""

    def test_dry_run_keeps_rows_and_files(self, media):
        _attempt(media, UserFactory(), "pronunciation/x.webm", 40)

        assert prune_pronunciation_audio(dry_run=True) == 1
        assert (media / "pronunciation/x.webm").exists()
        assert PronunciationAttempt.objects.get().audio_file.name == "pronunciation/x.webm"


@pytest.mark.django_db
class TestTTSCache:
    def test_unused_clips_go_with_their_files(self, media):
        stale = [_clip(media, f"mot {i}", f"audio/s{i}.mp3", 91) for i in range(3)]
        fresh = _clip(media, "frais", "audio/f.mp3", 10)

        assert prune_tts_cache() == 3

        assert list(AudioClip.objects.values_list("pk", flat=True)) == [fresh.pk]
        assert sorted(p.name for p in (media / "audio").iterdir()) == ["f.mp3"]
        assert all(not AudioClip.objects.filter(pk=c.pk).exists() for c in stale)

    def test_a_file_another_clip_still_uses_stays(self, media):
        _clip(media, "ancien", "audio/shared.mp3", 120)
        AudioClip.objects.create(
            text_content="nouveau", audio_file="audio/shared.mp3", language="fr", provider="gtts"
        )

        assert prune_tts_cache() == 1
        assert (media / "audio/shared.mp3").exists()

    def test_dry_run_and_zero_days(self, media, settings):
        _clip(media, "ancien", "audio/a.mp3", 120)

        assert prune_tts_cache(dry_run=True) == 1
        settings.RETENTION_TTS_UNUSED_DAYS = 0
        assert prune_tts_cache() == 0
        assert AudioClip.objects.count() == 1
        assert (media / "audio/a.mp3").exists()

    def test_logs_carry_counts_not_text(self, media, caplog):
        _clip(media, "Mon voisin Quentin Faribole", "audio/a.mp3", 120)
        caplog.set_level(logging.DEBUG)

        prune_tts_cache()

        assert "Faribole" not in caplog.text
        assert "a.mp3" not in caplog.text
        assert "1" in caplog.text


@pytest.mark.django_db
def test_a_clip_made_from_a_file_while_it_was_deleted_goes_too(media):
    """A request reuses the file on disk just before the prune deletes it: the
    new row would point at nothing, so it goes and the next play makes it again."""
    from apps.media import retention

    _clip(media, "ancien", "audio/a.mp3", 120)
    real_delete_files = retention.delete_files

    def a_request_slips_in(names):
        names = list(names)
        AudioClip.objects.create(
            text_content="ancien ", audio_file="audio/a.mp3", language="fr", provider="gemini_tts"
        )
        return real_delete_files(names)

    with patch("apps.media.retention.delete_files", a_request_slips_in):
        prune_tts_cache()

    assert AudioClip.objects.count() == 0
    assert not (media / "audio/a.mp3").exists()
