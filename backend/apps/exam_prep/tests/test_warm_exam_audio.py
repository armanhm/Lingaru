from io import StringIO
from unittest import mock

import pytest
from django.core.management import call_command

from apps.exam_prep.models import ExamExercise
from apps.media.models import AudioClip
from services.tts.keys import clip_cache_key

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


def _clip(text):
    return AudioClip.objects.create(
        text_content=text,
        audio_file="audio/x.mp3",
        language="fr",
        provider="gtts",
        cache_key=clip_cache_key(text, "fr", "gtts"),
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
