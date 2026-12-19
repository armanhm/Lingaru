"""Dictation only picks sentences in the learner's target language (issue #90)."""

from unittest.mock import MagicMock, patch

import pytest
from rest_framework.test import APIClient

from apps.content.models import Lesson, Topic, Vocabulary
from apps.media.models import AudioClip
from tests.factories import UserFactory


def _vocab_with_sentence(language):
    topic = Topic.objects.create(
        name_fr="Theme", name_en="Topic", order=1, difficulty_level=1, language=language
    )
    lesson = Lesson.objects.create(
        topic=topic, type="vocab", title="Lesson", order=1, difficulty=1, language=language
    )
    return Vocabulary.objects.create(
        lesson=lesson,
        french="mot",
        english="word",
        example_sentence=f"Sentence in {language}.",
        language=language,
    )


def _clip():
    clip = MagicMock(spec=AudioClip)
    clip.id = 1
    clip.text_content = "Sentence."
    clip.language = "fr"
    clip.provider = "gtts"
    clip.audio_file.url = "/media/audio/test.mp3"
    clip.audio_file.__bool__ = lambda self: True
    clip.created_at = "2026-12-18T10:00:00Z"
    return clip


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", [("fr", "en"), ("en", "fr")])
@patch("apps.media.views.get_or_create_audio")
def test_dictation_start_only_picks_the_learners_language(mock_audio, learner, other):
    mock_audio.return_value = _clip()
    _vocab_with_sentence(other)
    client = APIClient()
    client.force_authenticate(UserFactory(target_language=learner))

    assert client.get("/api/media/dictation/start/").status_code == 404
    mock_audio.assert_not_called()

    own = _vocab_with_sentence(learner)
    response = client.get("/api/media/dictation/start/")
    assert response.status_code == 200
    assert response.json()["sentence_id"] == own.id
    mock_audio.assert_called_once_with(text=f"Sentence in {learner}.", language=learner)
