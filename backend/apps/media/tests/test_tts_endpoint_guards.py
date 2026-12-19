"""/api/media/tts/ refuses text over the cap with a clear 400 and turns a TTS
failure into a 503, never a 500 (issue #89)."""

from unittest.mock import patch

import pytest
from rest_framework.test import APIClient

from tests.factories import UserFactory


def _client():
    client = APIClient()
    client.force_authenticate(UserFactory(target_language="fr"))
    return client


@pytest.mark.django_db
@patch("apps.media.views.get_or_create_audio")
def test_text_over_the_cap_is_a_400(mock_audio, settings):
    settings.TTS_MAX_CHARS = 10

    response = _client().post("/api/media/tts/", {"text": "a" * 11}, format="json")

    assert response.status_code == 400
    assert response.json()["text"] == ["Text is too long to read aloud (at most 10 characters)."]
    mock_audio.assert_not_called()


@pytest.mark.django_db
@patch("apps.media.views.get_or_create_audio")
def test_text_at_the_cap_is_accepted(mock_audio, settings):
    settings.TTS_MAX_CHARS = 10
    mock_audio.side_effect = RuntimeError("stop here")

    response = _client().post("/api/media/tts/", {"text": "a" * 10}, format="json")

    assert response.status_code == 503
    mock_audio.assert_called_once()


@pytest.mark.django_db
@patch("apps.media.views.get_or_create_audio", side_effect=RuntimeError("provider down"))
def test_a_tts_failure_is_a_503(_mock_audio):
    response = _client().post("/api/media/tts/", {"text": "Bonjour"}, format="json")

    assert response.status_code == 503
    assert response.json() == {"detail": "Audio is unavailable right now. Please try again."}
