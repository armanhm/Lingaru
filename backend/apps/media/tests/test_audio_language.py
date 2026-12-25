"""Speech to text and text to speech in media use the right language (issue #80).

The language is the content's own where it has one (a vocabulary word, an
exam exercise), else the learner's target language.
"""

from unittest.mock import MagicMock, patch

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from apps.content.models import Lesson, Topic, Vocabulary
from apps.exam_prep.models import ExamExercise
from apps.media.models import AudioClip
from tests.factories import UserFactory

LANGUAGES = ["fr", "en"]
PAIRS = [("fr", "en"), ("en", "fr")]


def _client(language):
    client = APIClient()
    client.force_authenticate(UserFactory(target_language=language))
    return client


def _audio():
    return SimpleUploadedFile("rec.webm", b"fake audio data", content_type="audio/webm")


def _stt(MockSTT, text="mot"):
    instance = MagicMock()
    instance.transcribe.return_value = MagicMock(
        transcription=text, provider="groq_whisper", language="fr"
    )
    MockSTT.return_value = instance
    return instance


def _clip(language):
    clip = MagicMock(spec=AudioClip)
    clip.id = 1
    clip.text_content = "mot"
    clip.language = language
    clip.provider = "gtts"
    clip.audio_file.url = "/media/audio/test.mp3"
    clip.audio_file.__bool__ = lambda self: True
    clip.created_at = "2026-12-19T10:00:00Z"
    return clip


def _vocab(language):
    topic = Topic.objects.create(
        name_fr="Theme", name_en="Topic", order=1, difficulty_level=1, language=language
    )
    lesson = Lesson.objects.create(
        topic=topic, type="vocab", title="Lesson", order=1, difficulty=1, language=language
    )
    return Vocabulary.objects.create(
        lesson=lesson, french="mot", english="word", language=language
    )


@pytest.mark.django_db
@pytest.mark.parametrize("learner", LANGUAGES)
@patch("apps.media.views.award_xp")
@patch("apps.media.views.safe_check_streak")
@patch("apps.media.views.GroqWhisperProvider")
def test_pronunciation_check_listens_in_the_learners_language(
    MockSTT, _streak, _xp, learner
):
    stt = _stt(MockSTT)

    response = _client(learner).post(
        "/api/media/pronunciation/check/",
        {"audio": _audio(), "expected_text": "mot"},
        format="multipart",
    )

    assert response.status_code == 200
    assert stt.transcribe.call_args.kwargs["language"] == learner


@pytest.mark.django_db
@pytest.mark.parametrize("learner, word_language", PAIRS)
@patch("apps.media.views.award_xp")
@patch("apps.media.views.safe_check_streak")
@patch("apps.media.views.GroqWhisperProvider")
def test_pronunciation_check_listens_in_the_words_language(
    MockSTT, _streak, _xp, learner, word_language
):
    word = _vocab(word_language)
    stt = _stt(MockSTT)

    response = _client(learner).post(
        "/api/media/pronunciation/check/",
        {"audio": _audio(), "expected_text": "mot", "vocabulary_id": word.id},
        format="multipart",
    )

    assert response.status_code == 200
    assert stt.transcribe.call_args.kwargs["language"] == word_language


@pytest.mark.django_db
@pytest.mark.parametrize("learner", LANGUAGES)
@patch("apps.media.views.GroqWhisperProvider")
def test_transcribe_listens_in_the_learners_language(MockSTT, learner):
    stt = _stt(MockSTT)

    response = _client(learner).post(
        "/api/media/transcribe/", {"audio": _audio()}, format="multipart"
    )

    assert response.status_code == 200
    assert stt.transcribe.call_args.kwargs["language"] == learner


@pytest.mark.django_db
@pytest.mark.parametrize("learner, exercise_language", PAIRS)
@patch("apps.media.views.GroqWhisperProvider")
def test_transcribe_listens_in_the_exercises_language(MockSTT, learner, exercise_language):
    exercise = ExamExercise.objects.create(
        section="EO",
        cefr_level="B2",
        title="Oral",
        language=exercise_language,
        content={"prompt_fr": "x", "prompt_en": "x"},
    )
    stt = _stt(MockSTT)

    response = _client(learner).post(
        "/api/media/transcribe/",
        {"audio": _audio(), "exercise_id": exercise.id},
        format="multipart",
    )

    assert response.status_code == 200
    assert stt.transcribe.call_args.kwargs["language"] == exercise_language


@pytest.mark.django_db
@pytest.mark.parametrize("learner", LANGUAGES)
@patch("apps.media.views.get_or_create_audio")
def test_tts_without_a_language_speaks_the_learners_language(mock_audio, learner):
    mock_audio.return_value = _clip(learner)

    response = _client(learner).post("/api/media/tts/", {"text": "mot"}, format="json")

    assert response.status_code == 200
    assert set(response.json()) == {
        "id", "text_content", "language", "provider", "audio_url", "created_at"
    }
    mock_audio.assert_called_once_with(text="mot", language=learner)


@pytest.mark.django_db
@pytest.mark.parametrize("learner, asked", PAIRS)
@patch("apps.media.views.get_or_create_audio")
def test_tts_with_a_language_keeps_it(mock_audio, learner, asked):
    mock_audio.return_value = _clip(asked)

    response = _client(learner).post(
        "/api/media/tts/", {"text": "mot", "language": asked}, format="json"
    )

    assert response.status_code == 200
    mock_audio.assert_called_once_with(text="mot", language=asked)


@pytest.mark.django_db
@pytest.mark.parametrize("asked", ["de", "zz"])
@patch("apps.media.views.get_or_create_audio")
def test_tts_rejects_an_unsupported_language(mock_audio, asked):
    mock_audio.return_value = _clip(asked)
    response = _client("fr").post(
        "/api/media/tts/", {"text": "mot", "language": asked}, format="json"
    )

    assert response.status_code == 400
    assert "language" in response.json()
    mock_audio.assert_not_called()
