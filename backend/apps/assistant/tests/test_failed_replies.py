"""A turn whose reply fails leaves nothing behind, and a retry is stored once (#84)."""

import io
from unittest.mock import MagicMock, patch

import pytest
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image

from apps.assistant.models import Conversation, ImageQuery, Message
from services.llm.base import LLMResponse
from services.stt.base import STTResult

CHAT = "/api/assistant/chat/"
VOICE = "/api/assistant/voice-chat/"
IMAGE = "/api/assistant/image-query/"
TEXT = "Hier je suis allé au marché et je achète des pommes."
PATHS = ("text", "voice", "image")


@pytest.fixture(autouse=True)
def fresh_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def client(api_client, user, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    api_client.force_authenticate(user=user)
    return api_client


@pytest.fixture
def ai():
    """The model, the ear and the voice, all stand-ins."""
    reply = LLMResponse(content="Et quoi d'autre ?", provider="gemini", tokens_used=5)
    router = MagicMock()
    router.generate.return_value = reply
    router.generate_with_image.return_value = reply
    with (
        patch("apps.assistant.views.create_llm_router", return_value=router),
        patch("apps.assistant.views.GroqWhisperProvider") as ear,
        patch("apps.assistant.views.get_or_create_audio") as voice,
    ):
        ear.return_value.transcribe.return_value = STTResult(
            transcription=TEXT, provider="groq_whisper", language="fr"
        )
        voice.return_value.audio_file.url = "/media/audio/x.mp3"
        router.ear = ear
        router.voice = voice
        yield router


def down(router):
    router.generate.side_effect = RuntimeError("all providers are down")
    router.generate_with_image.side_effect = RuntimeError("all providers are down")


def up(router):
    router.generate.side_effect = None
    router.generate_with_image.side_effect = None


def picture():
    out = io.BytesIO()
    Image.new("RGB", (4, 4)).save(out, format="PNG")
    return SimpleUploadedFile("menu.png", out.getvalue(), content_type="image/png")


def send(client, path, conversation=None, **extra):
    if conversation is not None:
        extra["conversation_id"] = conversation.pk
    if path == "text":
        return client.post(CHAT, {"message": TEXT, **extra}, format="json")
    if path == "voice":
        audio = SimpleUploadedFile("voice.webm", b"sound", content_type="audio/webm")
        return client.post(VOICE, {"audio": audio, **extra}, format="multipart")
    return client.post(IMAGE, {"image": picture(), "question": TEXT, **extra}, format="multipart")


def stored():
    return (
        Conversation.objects.count(),
        Message.objects.count(),
        ImageQuery.objects.count(),
    )


@pytest.mark.django_db
@pytest.mark.parametrize("path", PATHS)
class TestAFailedReply:
    def test_leaves_no_new_chat(self, client, ai, path):
        down(ai)
        assert send(client, path).status_code == 503
        assert stored() == (0, 0, 0)

    def test_leaves_no_message_in_an_open_chat(self, client, user, ai, path):
        chat = Conversation.objects.create(user=user, title="Au marché")
        down(ai)
        assert send(client, path, chat).status_code == 503
        assert stored() == (1, 0, 0)

    def test_sent_again_is_stored_once(self, client, ai, path):
        down(ai)
        send(client, path)
        up(ai)
        response = send(client, path)

        assert response.status_code == 200
        assert stored() == (1, 2, 1 if path == "image" else 0)
        chat = Conversation.objects.get()
        assert response.data["conversation_id"] == chat.pk
        assert list(chat.messages.order_by("pk").values_list("role", flat=True)) == [
            "user",
            "assistant",
        ]

    def test_a_chat_of_another_learner_is_still_404(self, client, ai, path):
        from tests.factories import UserFactory

        chat = Conversation.objects.create(user=UserFactory(), title="Privé")
        assert send(client, path, chat).status_code == 404
        assert stored() == (1, 0, 0)


@pytest.mark.django_db
class TestWhatTheLearnerSaid:
    def test_a_voice_reply_that_fails_gives_back_what_was_said(self, client, ai):
        down(ai)
        assert send(client, "voice").data["transcription"] == TEXT

    def test_a_recording_that_is_not_heard_leaves_nothing(self, client, ai):
        ai.ear.return_value.transcribe.side_effect = RuntimeError("no ear")
        response = send(client, "voice")
        assert response.status_code == 503
        assert "transcription" not in response.data
        assert stored() == (0, 0, 0)

    def test_the_model_gets_the_new_message_after_the_stored_ones(self, client, user, ai):
        chat = Conversation.objects.create(user=user, title="Au marché")
        Message.objects.create(conversation=chat, role="user", content="Bonjour")
        Message.objects.create(conversation=chat, role="assistant", content="Salut !")
        send(client, "text", chat)
        assert ai.generate.call_args.kwargs["messages"] == [
            {"role": "user", "content": "Bonjour"},
            {"role": "assistant", "content": "Salut !"},
            {"role": "user", "content": TEXT},
        ]

    def test_nothing_is_checked_for_mistakes_when_the_reply_fails(
        self, client, ai, django_capture_on_commit_callbacks
    ):
        down(ai)
        with (
            patch("apps.assistant.views.queue_check") as queue,
            django_capture_on_commit_callbacks(execute=True),
        ):
            send(client, "text")
        queue.assert_not_called()


@pytest.mark.django_db
@pytest.mark.parametrize("path", ("text", "image"))
class TestTheSameSendAgain:
    """The answer was lost on its way (a cut line, a gateway timeout): the page sends again
    with the same key."""

    def test_an_answered_send_is_answered_from_the_first(self, client, ai, path):
        first = send(client, path, send_key="k1")
        again = send(client, path, send_key="k1")

        assert again.status_code == 200
        assert again.data == first.data
        assert stored()[:2] == (1, 2)
        assert ai.generate.call_count + ai.generate_with_image.call_count == 1

    def test_a_send_still_being_answered_is_not_started_twice(self, client, ai, path):
        def answer(**kwargs):
            inner = send(client, path, send_key="k1")
            assert inner.status_code == 409
            return LLMResponse(content="Voilà", provider="gemini", tokens_used=1)

        ai.generate.side_effect = answer
        ai.generate_with_image.side_effect = answer
        assert send(client, path, send_key="k1").status_code == 200
        assert stored()[:2] == (1, 2)

    def test_a_failed_send_can_be_sent_again_at_once(self, client, ai, path):
        down(ai)
        assert send(client, path, send_key="k1").status_code == 503
        up(ai)
        assert send(client, path, send_key="k1").status_code == 200
        assert stored()[:2] == (1, 2)

    def test_the_same_words_with_another_key_are_another_message(self, client, ai, path):
        send(client, path, send_key="k1")
        send(client, path, send_key="k2")
        assert stored()[:2] == (2, 4)

    def test_a_key_is_the_learners_own(self, client, ai, path):
        from tests.factories import UserFactory

        send(client, path, send_key="k1")
        client.force_authenticate(user=UserFactory())
        send(client, path, send_key="k1")
        assert stored()[:2] == (2, 4)

    def test_a_cache_that_is_down_never_stops_the_chat(self, client, ai, path):
        with patch("apps.assistant.send_once.cache") as broken:
            broken.add.side_effect = ConnectionError("no cache")
            broken.set.side_effect = ConnectionError("no cache")
            assert send(client, path, send_key="k1").status_code == 200
