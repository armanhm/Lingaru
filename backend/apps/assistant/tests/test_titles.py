"""The title of a new agent, voice or image conversation is in the learner's interface language."""

import io
from unittest.mock import MagicMock, patch

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework.test import APIClient

from apps.agents.models import Agent
from apps.assistant.models import Conversation
from services.llm.base import LLMResponse
from services.stt.base import STTResult

pytestmark = pytest.mark.django_db

REPLY = LLMResponse(content="Bien.", provider="gemini", tokens_used=1)
LANGUAGES = pytest.mark.parametrize("language", ["fr", "en", None])
SAID = "Je voudrais une baguette et deux croissants, merci"


@pytest.fixture
def learner(django_user_model):
    return django_user_model.objects.create_user(username="camille", password="x-12345678")


def _post(learner, language, url, data, **kwargs):
    learner.ui_language = language
    learner.save(update_fields=["ui_language"])
    client = APIClient()
    client.force_authenticate(learner)
    response = client.post(url, data, **kwargs)
    assert response.status_code < 300, response.data
    return Conversation.objects.get(user=learner).title


@LANGUAGES
def test_agent_run(learner, language):
    Agent.objects.create(slug="guide", name="Guide", is_active=True)
    title = _post(learner, language, "/api/agents/guide/start/", {}, format="json")
    assert title == {"fr": "Guide, nouvelle session"}.get(language, "Guide, new session")


@LANGUAGES
@pytest.mark.parametrize(
    ("question", "french", "english"),
    [
        ("C'est quoi ?", "Image\u00a0: C'est quoi ?", "Image: C'est quoi ?"),
        (SAID, f"Image\u00a0: {SAID[:40]}", f"Image: {SAID[:40]}"),
        ("", "Question sur une image", "Image query"),
    ],
)
def test_image_query(learner, language, question, french, english):
    picture = io.BytesIO()
    Image.new("RGB", (10, 10)).save(picture, format="JPEG")
    image = SimpleUploadedFile("menu.jpg", picture.getvalue(), content_type="image/jpeg")
    with patch("apps.assistant.engine.create_llm_router") as router:
        router.return_value.generate_with_image.return_value = REPLY
        title = _post(
            learner,
            language,
            "/api/assistant/image-query/",
            {"image": image, "question": question},
            format="multipart",
        )
    assert title == (french if language == "fr" else english)


@LANGUAGES
@pytest.mark.parametrize(("said", "excerpt"), [("Bonjour", "Bonjour"), (SAID, f"{SAID[:40]}...")])
def test_voice_chat(learner, language, said, excerpt):
    audio = SimpleUploadedFile("a.webm", b"sound", content_type="audio/webm")
    with (
        patch("apps.assistant.engine.create_llm_router") as router,
        patch("apps.assistant.views.GroqWhisperProvider") as whisper,
        patch("apps.assistant.views.get_or_create_audio") as speech,
    ):
        router.return_value.generate.return_value = REPLY
        whisper.return_value.transcribe.return_value = STTResult(
            transcription=said, provider="groq_whisper", language="fr"
        )
        speech.return_value = MagicMock(**{"audio_file.url": "/media/a.mp3"})
        title = _post(
            learner, language, "/api/assistant/voice-chat/", {"audio": audio}, format="multipart"
        )
    assert title == (f"Voix\u00a0: {excerpt}" if language == "fr" else f"Voice: {excerpt}")
