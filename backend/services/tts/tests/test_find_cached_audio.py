"""find_cached_audio looks a clip up by its cache key and never synthesises."""

from datetime import timedelta
from unittest.mock import patch

import pytest
from django.utils import timezone

from apps.media.models import AudioClip
from services.tts.keys import clip_cache_key
from services.tts.service import find_cached_audio, find_cached_audios

pytestmark = pytest.mark.django_db


def _clip(text, language="fr", provider="gtts"):
    return AudioClip.objects.create(
        text_content=text,
        audio_file="audio/x.mp3",
        language=language,
        provider=provider,
        cache_key=clip_cache_key(text, language, provider),
    )


@patch("services.tts.service._synthesize")
def test_returns_the_clip_when_one_exists(synth):
    clip = _clip("Bonjour tout le monde")
    assert find_cached_audio("Bonjour tout le monde", "fr") == clip
    synth.assert_not_called()


@patch("services.tts.service._synthesize")
def test_returns_a_gemini_clip_too(synth):
    clip = _clip("Salut", provider="gemini_tts")
    assert find_cached_audio("Salut", "fr") == clip
    synth.assert_not_called()


@patch("services.tts.service._synthesize")
def test_returns_none_without_a_clip_and_does_not_synthesise(synth):
    _clip("Bonjour", language="en")
    assert find_cached_audio("Bonjour", "fr") is None
    synth.assert_not_called()


def test_marks_the_clip_used():
    clip = _clip("Bonjour")
    old = timezone.now() - timedelta(days=60)
    AudioClip.objects.filter(pk=clip.pk).update(last_used_at=old)
    find_cached_audio("Bonjour", "fr")
    clip.refresh_from_db()
    assert clip.last_used_at > old + timedelta(days=30)


@patch("services.tts.service._synthesize")
def test_several_texts_are_looked_up_at_once(synth, django_assert_num_queries):
    first, second = _clip("Un"), _clip("Deux", provider="gemini_tts")
    _clip("Deux")
    AudioClip.objects.update(last_used_at=timezone.now() - timedelta(days=60))
    with django_assert_num_queries(2):  # the clips, then their use
        found = find_cached_audios(["Un", "Deux", "Trois"], "fr")
    assert found == {"Un": first, "Deux": second}
    with django_assert_num_queries(0):
        assert find_cached_audios([], "fr") == {}
    synth.assert_not_called()
