"""After a provider-side Gemini TTS failure (quota, rate limit, timeout,
connection, 5xx) the service skips Gemini for a while and serves or makes gTTS
clips (review of #89). Outside the cooldown Gemini is tried first. A failure
tied to one request (a 4xx such as a safety block, a reply with no audio) falls
back for that request only: the cooldown is shared by every learner."""

import logging
from datetime import timedelta
from unittest.mock import MagicMock, patch

import httpx
import pytest
from django.core.cache import cache
from django.utils import timezone
from google.genai import errors

from apps.media.models import AudioClip
from services.tts.gemini_provider import GeminiTTSNoAudio
from services.tts.keys import clip_cache_key
from services.tts.service import GEMINI_COOLDOWN_KEY, get_or_create_audio


def _api_error(code, status):
    body = {"error": {"code": code, "status": status, "message": "refused"}}
    if code >= 500:
        return errors.ServerError(code, body)
    return errors.ClientError(code, body)


@pytest.fixture
def providers(settings):
    settings.GEMINI_API_KEY = "test-key"
    settings.TTS_GEMINI_COOLDOWN_SECONDS = 3600
    with (
        patch("services.tts.service.GeminiTTSProvider") as gemini,
        patch("services.tts.service.GTTSProvider") as gtts,
    ):
        gemini.return_value.synthesize.side_effect = _api_error(429, "RESOURCE_EXHAUSTED")
        gtts.return_value.synthesize.return_value = MagicMock(
            audio_path="audio/g.mp3", provider="gtts"
        )
        yield gemini, gtts


@pytest.mark.django_db
def test_a_gemini_failure_starts_the_cooldown_and_the_next_play_skips_gemini(providers):
    gemini, gtts = providers

    first = get_or_create_audio("Bonjour", language="fr")
    assert cache.get(GEMINI_COOLDOWN_KEY)
    assert gemini.return_value.synthesize.call_count == 1

    second = get_or_create_audio("Bonjour", language="fr")

    assert second.pk == first.pk
    assert second.cache_key == clip_cache_key("Bonjour", "fr", "gtts")
    assert gemini.return_value.synthesize.call_count == 1
    assert gtts.return_value.synthesize.call_count == 1


@pytest.mark.django_db
def test_during_the_cooldown_a_new_text_is_made_with_gtts(providers):
    gemini, gtts = providers
    cache.set(GEMINI_COOLDOWN_KEY, True, 60)

    clip = get_or_create_audio("Merci", language="fr")

    assert clip.provider == "gtts"
    gemini.assert_not_called()


@pytest.mark.django_db
def test_after_the_cooldown_gemini_is_tried_again(providers):
    gemini, _ = providers
    get_or_create_audio("Bonjour", language="fr")
    cache.delete(GEMINI_COOLDOWN_KEY)  # the cooldown expired

    get_or_create_audio("Bonjour", language="fr")

    assert gemini.return_value.synthesize.call_count == 2


@pytest.mark.django_db
def test_a_gemini_clip_is_served_when_there_is_no_cooldown(providers):
    gemini, gtts = providers
    AudioClip.objects.create(
        text_content="Salut", audio_file="audio/s.wav", language="fr", provider="gemini_tts"
    )

    clip = get_or_create_audio("Salut", language="fr")

    assert clip.provider == "gemini_tts"
    gemini.assert_not_called()
    gtts.assert_not_called()


@pytest.mark.django_db
def test_zero_seconds_turns_the_cooldown_off(providers, settings):
    settings.TTS_GEMINI_COOLDOWN_SECONDS = 0
    get_or_create_audio("Bonjour", language="fr")
    assert cache.get(GEMINI_COOLDOWN_KEY) is None


@pytest.mark.django_db
def test_a_broken_cache_tries_gemini_as_before(providers, caplog):
    gemini, _ = providers
    caplog.set_level(logging.DEBUG)
    with (
        patch("services.tts.service.cache.get", side_effect=ConnectionError("down")),
        patch("services.tts.service.cache.set", side_effect=ConnectionError("down")),
    ):
        clip = get_or_create_audio("Bonjour", language="fr")
        get_or_create_audio("Bonjour", language="fr")

    assert clip.provider == "gtts"
    assert gemini.return_value.synthesize.call_count == 2


@pytest.mark.django_db
@pytest.mark.parametrize(
    "error",
    [
        _api_error(429, "RESOURCE_EXHAUSTED"),
        _api_error(503, "UNAVAILABLE"),
        httpx.ReadTimeout("timed out"),
        httpx.ConnectError("refused"),
        TimeoutError(),
    ],
    ids=["429", "503", "timeout", "connect", "builtin-timeout"],
)
def test_provider_side_errors_start_the_cooldown(providers, error):
    gemini, _ = providers
    gemini.return_value.synthesize.side_effect = error

    clip = get_or_create_audio("Bonjour", language="fr")

    assert clip.provider == "gtts"
    assert cache.get(GEMINI_COOLDOWN_KEY)


@pytest.mark.django_db
@pytest.mark.parametrize(
    "error",
    [
        _api_error(400, "INVALID_ARGUMENT"),
        _api_error(403, "PERMISSION_DENIED"),
        GeminiTTSNoAudio("no audio in the reply"),
        RuntimeError("unexpected"),
    ],
    ids=["400", "403", "safety-block-no-audio", "other"],
)
def test_request_errors_fall_back_once_without_a_cooldown(providers, error):
    gemini, gtts = providers
    gemini.return_value.synthesize.side_effect = error

    first = get_or_create_audio("Bonjour", language="fr")
    assert first.provider == "gtts"
    assert cache.get(GEMINI_COOLDOWN_KEY) is None

    get_or_create_audio("Merci", language="fr")

    assert gemini.return_value.synthesize.call_count == 2


@pytest.mark.django_db
def test_during_the_cooldown_a_cached_gemini_clip_is_still_served(providers):
    gemini, gtts = providers
    cached = AudioClip.objects.create(
        text_content="Salut", audio_file="audio/s.wav", language="fr", provider="gemini_tts"
    )
    AudioClip.objects.filter(pk=cached.pk).update(last_used_at=timezone.now() - timedelta(days=40))
    cache.set(GEMINI_COOLDOWN_KEY, True, 60)

    clip = get_or_create_audio("Salut", language="fr")

    assert clip.pk == cached.pk
    assert AudioClip.objects.count() == 1
    gemini.assert_not_called()
    gtts.assert_not_called()
    clip.refresh_from_db()
    assert timezone.now() - clip.last_used_at < timedelta(minutes=1)


@pytest.mark.django_db
def test_during_the_cooldown_the_gemini_clip_wins_over_the_gtts_one(providers):
    gemini, gtts = providers
    AudioClip.objects.create(
        text_content="Salut", audio_file="audio/s.mp3", language="fr", provider="gtts"
    )
    preferred = AudioClip.objects.create(
        text_content="Salut", audio_file="audio/s.wav", language="fr", provider="gemini_tts"
    )
    cache.set(GEMINI_COOLDOWN_KEY, True, 60)

    assert get_or_create_audio("Salut", language="fr").pk == preferred.pk
    gtts.assert_not_called()
