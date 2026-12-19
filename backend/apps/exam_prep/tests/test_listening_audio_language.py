"""Listening (CO) audio is read in the exercise's language (issue #80)."""

from unittest.mock import MagicMock, patch

import pytest
from rest_framework.test import APIClient

from apps.exam_prep.models import ExamExercise
from tests.factories import UserFactory


@pytest.mark.django_db
@pytest.mark.parametrize("language", ["fr", "en"])
@patch("services.tts.service.get_or_create_audio")
def test_listening_audio_is_read_in_the_exercises_language(mock_audio, language):
    ExamExercise.objects.create(
        section="CO",
        cefr_level="B1",
        title="Listening",
        content={
            "passage_fr": f"Passage in {language}.",
            "questions": [{"prompt": "Q", "options": ["a", "b"], "correct_answer": "a"}],
        },
        language=language,
    )
    clip = MagicMock()
    clip.audio_file.url = "/media/audio/passage.mp3"
    mock_audio.return_value = clip
    client = APIClient()
    client.force_authenticate(UserFactory(target_language=language))

    response = client.post(
        "/api/exam-prep/sessions/start/", {"section": "CO", "cefr_level": "B1"}, format="json"
    )

    assert response.status_code == 201
    mock_audio.assert_called_once_with(f"Passage in {language}.", language=language)
    assert response.json()["exercises"][0]["content"]["audio_url"].endswith("/passage.mp3")
