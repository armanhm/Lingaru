from io import StringIO
from unittest import mock

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from google.genai import errors

from apps.exam_prep.models import ExamExercise
from apps.media.models import AudioClip
from services.tts.keys import clip_cache_key
from services.tts.service import find_cached_audio, get_or_create_audio

pytestmark = pytest.mark.django_db


def _co(text, active=True):
    return ExamExercise.objects.create(
        section="CO",
        cefr_level="A1",
        title=text,
        language="fr",
        is_active=active,
        content={"passage_fr": text, "questions": [{"prompt": "q", "options": ["a"]}]},
    )


def _clip(text, provider="gtts"):
    return AudioClip.objects.create(
        text_content=text,
        audio_file=f"audio/{provider}.mp3",
        language="fr",
        provider=provider,
        cache_key=clip_cache_key(text, "fr", provider),
    )


def _run(*args):
    out = StringIO()
    call_command("warm_exam_audio", *args, stdout=out)
    return out.getvalue().strip()


def test_warm_exam_audio_dry_run_creates_nothing():
    _co("Premier passage secret")
    _co("Second passage secret")
    _co("Passage inactif", active=False)
    _clip("Premier passage secret")
    with mock.patch(
        "apps.exam_prep.management.commands.warm_exam_audio.get_or_create_audio"
    ) as tts:
        assert _run("--dry-run") == "checked=2 cached=1 created=0 failed=0"
    tts.assert_not_called()


def test_warm_exam_audio_creates_missing_and_continues_on_failure():
    for text in ("Passage un", "Passage deux", "Passage trois"):
        _co(text)

    def fake(text, language):
        if text == "Passage deux":
            raise RuntimeError("provider said: Passage deux")
        return mock.Mock()

    with mock.patch(
        "apps.exam_prep.management.commands.warm_exam_audio.get_or_create_audio", side_effect=fake
    ) as tts:
        out = _run()
    assert out == "checked=3 cached=0 created=2 failed=1"
    assert tts.call_count == 3
    assert "Passage" not in out


# --upgrade: the better voice for the passages that have only the free one


WARM = "apps.exam_prep.management.commands.warm_exam_audio"


@pytest.fixture
def gemini(settings):
    """The Gemini voice, faked; the free one must not be asked."""
    settings.GEMINI_API_KEY = "test-key"
    with (
        mock.patch("services.tts.service.GeminiTTSProvider") as provider,
        mock.patch("services.tts.service.GTTSProvider") as free,
        mock.patch(f"{WARM}.time.sleep") as sleep,
    ):
        speak = provider.return_value.synthesize
        speak.side_effect = lambda text, language: mock.Mock(
            audio_path=f"audio/better-{len(text)}.wav", provider="gemini_tts"
        )
        speak.pauses = sleep
        yield speak
        free.assert_not_called()


def _quota():
    body = {"error": {"code": 429, "status": "RESOURCE_EXHAUSTED", "message": "Passage un"}}
    return errors.ClientError(429, body)


def test_upgrade_makes_the_better_voice_only_where_the_free_one_stands_alone(gemini):
    for text in ("Sans rien", "Libre", "Les deux"):
        _co(text)
    free = _clip("Libre")
    _clip("Les deux")
    _clip("Les deux", "gemini_tts")
    assert _run("--upgrade") == "free=1 upgraded=1 failed=0"
    gemini.assert_called_once_with(text="Libre", language="fr")
    # The free one stays; the better one is played, in an exam as in practice.
    assert AudioClip.objects.filter(pk=free.pk).exists()
    better = AudioClip.objects.get(audio_file="audio/better-5.wav")
    assert find_cached_audio("Libre", "fr") == better
    assert get_or_create_audio("Libre", language="fr") == better
    assert _run("--upgrade") == "free=0 upgraded=0 failed=0"


def test_upgrade_stops_at_the_first_quota_error_and_loses_nothing(gemini):
    texts = ("Passage un", "Passage deux", "Passage trois")
    for text in texts:
        _co(text)
        _clip(text)
    made = mock.Mock(audio_path="audio/b.wav", provider="gemini_tts")
    gemini.side_effect = [made, _quota(), made]
    out = _run("--upgrade")
    assert out.splitlines() == [
        "Stopped: Gemini's quota is spent, or it is not answering. Run it again later.",
        "free=3 upgraded=1 failed=1",
    ]
    assert gemini.call_count == 2
    assert AudioClip.objects.filter(provider="gtts").count() == 3


def test_upgrade_goes_on_after_a_passage_that_fails(gemini):
    for text in ("Passage un", "Passage deux"):
        _co(text)
        _clip(text)
    made = mock.Mock(audio_path="audio/b.wav", provider="gemini_tts")
    gemini.side_effect = [RuntimeError("provider said: Passage un"), made]
    assert _run("--upgrade") == "free=2 upgraded=1 failed=1"


def test_upgrade_waits_between_calls_as_gemini_takes_three_a_minute(gemini):
    for text in ("Passage un", "Passage deux", "Passage trois"):
        _co(text)
        _clip(text)
    assert _run("--upgrade") == "free=3 upgraded=3 failed=0"
    assert [call.args for call in gemini.pauses.call_args_list] == [(21,), (21,)]


def test_upgrade_dry_run_counts_and_asks_for_nothing(gemini):
    _co("Libre")
    _clip("Libre")
    assert _run("--upgrade", "--dry-run") == "free=1 upgraded=0 failed=0"
    gemini.assert_not_called()


def test_upgrade_needs_the_key(settings):
    settings.GEMINI_API_KEY = ""
    with pytest.raises(CommandError):
        _run("--upgrade")
