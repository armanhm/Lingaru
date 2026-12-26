"""A turn whose reply fails leaves nothing behind, and a retry is stored once (#84)."""

import io
from unittest.mock import MagicMock, patch

import pytest
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import OperationalError, connection
from PIL import Image

from apps.assistant import send_once
from apps.assistant.models import Conversation, ImageQuery, Message
from apps.assistant.views import ImageQueryView
from services.llm.base import LLMResponse
from services.stt.base import STTResult
from tests.factories import UserFactory

CHAT = "/api/assistant/chat/"
VOICE = "/api/assistant/voice-chat/"
IMAGE = "/api/assistant/image-query/"
SENDS = "/api/assistant/sends/"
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
        patch("apps.assistant.engine.create_llm_router", return_value=router),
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
            patch("apps.assistant.engine.queue_check") as queue,
            django_capture_on_commit_callbacks(execute=True),
        ):
            send(client, "text")
        queue.assert_not_called()


@pytest.mark.django_db
@pytest.mark.parametrize("path", PATHS)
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
            assert send(client, path, send_key="k1").status_code == 409
            assert client.get(f"{SENDS}k1/").data == {"status": "running"}
            return LLMResponse(content="Voilà", provider="gemini", tokens_used=1)

        ai.generate.side_effect = answer
        ai.generate_with_image.side_effect = answer
        assert send(client, path, send_key="k1").status_code == 200
        assert stored()[:2] == (1, 2)

    def test_a_failed_send_can_be_sent_again_at_once(self, client, ai, path):
        down(ai)
        assert send(client, path, send_key="k1").status_code == 503
        assert client.get(f"{SENDS}k1/").data == {"status": "unknown"}
        up(ai)
        assert send(client, path, send_key="k1").status_code == 200
        assert stored()[:2] == (1, 2)

    def test_the_same_words_with_another_key_are_another_message(self, client, ai, path):
        send(client, path, send_key="k1")
        send(client, path, send_key="k2")
        assert stored()[:2] == (2, 4)

    def test_a_key_is_the_learners_own(self, client, ai, path):
        send(client, path, send_key="k1")
        client.force_authenticate(user=UserFactory())
        assert client.get(f"{SENDS}k1/").data == {"status": "unknown"}
        send(client, path, send_key="k1")
        assert stored()[:2] == (2, 4)

    def test_a_cache_that_is_down_never_stops_the_chat(self, client, ai, path):
        with patch("apps.assistant.send_once.cache") as broken:
            for call in (broken.add, broken.get, broken.set, broken.delete):
                call.side_effect = ConnectionError("no cache")
            assert send(client, path, send_key="k1").status_code == 200
            assert client.get(f"{SENDS}k1/").status_code == 503

    def test_the_page_can_ask_what_became_of_a_send(self, client, ai, path):
        assert client.get(f"{SENDS}k1/").data == {"status": "unknown"}
        chat = send(client, path, send_key="k1").data["conversation_id"]
        assert client.get(f"{SENDS}k1/").data == {"status": "stored", "conversation_id": chat}

    def test_only_ids_are_kept(self, client, ai, path):
        with patch("apps.assistant.send_once.cache", wraps=cache) as kept:
            send(client, path, send_key="k1")
        written = repr(kept.add.call_args_list) + repr(kept.set.call_args_list)
        assert '"user"' in written.replace("'", '"')
        assert "marché" not in written and "quoi" not in written

    def test_a_worker_that_ends_once_the_turn_is_stored_leaves_one_turn(self, client, ai, path):
        with (
            patch("apps.assistant.engine._reward_conversation", side_effect=SystemExit(1)),
            patch.object(ImageQueryView, "answer", side_effect=SystemExit(1)),
            pytest.raises(SystemExit),
        ):
            send(client, path, send_key="k1")
        again = send(client, path, send_key="k1")

        assert again.status_code == 200
        assert stored()[:2] == (1, 2)

    def test_a_turn_that_cannot_be_stored_is_not_stored_in_part(self, client, ai, path):
        """The key is written as the last step, so failing there tests the transaction."""
        client.raise_request_exception = False
        with patch("apps.assistant.views.remember_turn", side_effect=RuntimeError("disk full")):
            assert send(client, path, send_key="k1").status_code == 500
        assert stored() == (0, 0, 0)

        assert send(client, path, send_key="k1").status_code == 200
        assert stored()[:2] == (1, 2)

    def test_a_key_whose_turn_was_rolled_back_is_free(self, client, ai, path):
        """The ids are written before the commit: when it fails, they lead nowhere."""
        client.raise_request_exception = False

        def then_fail(*args, **kwargs):
            send_once.remember_turn(*args, **kwargs)
            raise RuntimeError("the commit failed")

        with patch("apps.assistant.views.remember_turn", side_effect=then_fail):
            assert send(client, path, send_key="k1").status_code == 500
        assert client.get(f"{SENDS}k1/").data == {"status": "unknown"}
        assert send(client, path, send_key="k1").status_code == 200
        assert stored()[:2] == (1, 2)


@pytest.mark.django_db
class TestAfterTheTurnIsStored:
    @pytest.mark.parametrize("path", ("text", "voice"))
    def test_xp_that_fails_does_not_fail_the_reply(self, client, user, ai, path):
        chat = Conversation.objects.create(user=user, title="Au marché")
        for _ in range(4):
            Message.objects.create(conversation=chat, role="user", content="Oui")
        with patch(
            "apps.gamification.services.record_activity", side_effect=RuntimeError("locked")
        ) as xp:
            assert send(client, path, chat, send_key="k1").status_code == 200
        xp.assert_called_once()

    def test_a_voice_turn_is_stored_before_the_speech_is_made(self, client, ai):
        ai.voice.side_effect = lambda **kwargs: seen.append(Message.objects.count())
        seen = []
        assert send(client, "voice").data["ai_response_audio_url"] is None
        assert seen == [2]

    def test_a_voice_answer_given_again_still_speaks(self, client, ai):
        send(client, "voice", send_key="k1")
        again = send(client, "voice", send_key="k1")
        assert again.data["ai_response_audio_url"].endswith("/media/audio/x.mp3")
        assert ai.ear.return_value.transcribe.call_count == 1


@pytest.mark.django_db
def test_a_recording_without_words_is_refused(client, ai):
    ai.ear.return_value.transcribe.return_value = STTResult(
        transcription=" ", provider="groq_whisper", language="fr"
    )
    assert send(client, "voice").status_code == 422
    ai.generate.assert_not_called()
    assert stored() == (0, 0, 0)


@pytest.mark.django_db
@pytest.mark.parametrize("url", (CHAT, IMAGE, VOICE))
def test_a_body_that_is_no_object_is_refused(client, ai, url):
    client.raise_request_exception = False
    # The picture and voice paths take JSON bodies too, and refuse them for want of a file.
    assert client.post(url, [{"message": "x"}], format="json").status_code == 400


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("path", PATHS)
class TestACommitThatFails:
    """The ids of the turn are free again then, and SQLite gives them to the next one.
    PostgreSQL does not, so the tests give that turn these ids themselves."""

    def fail(self, client, path):
        """Send A, whose commit fails. Answers what the cache was given for it."""
        client.raise_request_exception = False
        with (
            patch.object(connection, "commit", side_effect=OperationalError("database is locked")),
            patch("apps.assistant.send_once.cache", wraps=cache) as kept,
        ):
            assert send(client, path, send_key="a").status_code == 500
        assert stored() == (0, 0, 0)
        name, held, _ = next(c.args for c in kept.set.call_args_list if isinstance(c.args[1], dict))
        return name, held

    def another_turn(self, user, held):
        chat = Conversation.objects.create(user=user, title="Autre chose")
        for pk, role in ((held["user"], "user"), (held["reply"], "assistant")):
            Message.objects.create(pk=pk, conversation=chat, role=role, content="Autre chose")

    def says_unknown_and_stores_a(self, client, path):
        assert client.get(f"{SENDS}a/").data == {"status": "unknown"}
        assert send(client, path, send_key="a").status_code == 200
        assert Message.objects.filter(role="user", content__contains=TEXT).count() == 1
        assert Message.objects.count() == 4

    def test_frees_the_key(self, client, user, ai, path):
        name, held = self.fail(client, path)
        assert cache.get(name) is None
        self.another_turn(user, held)
        self.says_unknown_and_stores_a(client, path)

    def test_a_worker_that_died_before_the_commit_is_not_taken_for_another_turn(
        self, client, user, ai, path
    ):
        name, held = self.fail(client, path)
        cache.set(name, held)  # it never got to free its key
        self.another_turn(user, held)
        self.says_unknown_and_stores_a(client, path)

    def test_the_error_is_the_one_that_happened(self, client, ai, path):
        with (
            patch.object(connection, "commit", side_effect=OperationalError("database is locked")),
            patch("apps.assistant.send_once._stored_turn", side_effect=ValueError("also down")),
            pytest.raises(OperationalError, match="database is locked"),
        ):
            send(client, path, send_key="a")
