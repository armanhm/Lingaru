"""Bounded chat cost on every path (#79): web chat, voice chat and the bot."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.assistant.history import approx_tokens
from apps.assistant.models import Conversation, Message
from services.llm.base import LLMResponse
from services.stt.base import STTResult

REPLY = LLMResponse(content="D'accord.", provider="gemini", tokens_used=5)


@pytest.fixture
def client(api_client, user):
    api_client.force_authenticate(user=user)
    return api_client


@pytest.fixture
def long_conversation(user):
    conversation = Conversation.objects.create(user=user, title="Long chat")
    rows = []
    for i in range(150):
        rows.append(Message(conversation=conversation, role="user", content=f"u{i} " + "a" * 400))
        rows.append(
            Message(conversation=conversation, role="assistant", content=f"t{i} " + "b" * 400)
        )
    Message.objects.bulk_create(rows)
    return conversation


@pytest.fixture
def chat_router():
    router = MagicMock()
    router.generate.return_value = REPLY
    with patch("apps.assistant.engine.create_llm_router", return_value=router):
        yield router


@pytest.fixture
def summary_router():
    router = MagicMock()
    router.generate.return_value = LLMResponse(content="Recap.", provider="gemini", tokens_used=1)
    with patch("apps.assistant.summary.create_llm_router", return_value=router):
        yield router


def sent(router):
    kwargs = router.generate.call_args.kwargs
    return kwargs["messages"], kwargs["system_prompt"]


def tokens(messages):
    return sum(approx_tokens(m["content"]) for m in messages)


@pytest.mark.django_db
class TestWebChat:
    def test_long_conversation_sends_a_bounded_history(
        self, client, long_conversation, chat_router, summary_router
    ):
        response = client.post(
            "/api/assistant/chat/",
            {"message": "Et maintenant ?", "conversation_id": long_conversation.pk},
            format="json",
        )

        assert response.status_code == 200
        messages, _ = sent(chat_router)
        assert tokens(messages) <= 6000
        assert messages[-1] == {"role": "user", "content": "Et maintenant ?"}

    def test_summary_is_in_the_system_prompt_as_earlier_context(
        self, client, long_conversation, chat_router, summary_router
    ):
        first = Message.objects.filter(conversation=long_conversation).order_by("pk")[9]
        long_conversation.summary = "The learner talked about their trip to Lyon."
        long_conversation.summary_through = first.pk
        long_conversation.save()

        client.post(
            "/api/assistant/chat/",
            {"message": "Et maintenant ?", "conversation_id": long_conversation.pk},
            format="json",
        )

        messages, system_prompt = sent(chat_router)
        assert "The learner talked about their trip to Lyon." in system_prompt
        assert "Earlier in this conversation" in system_prompt
        assert all("trip to Lyon" not in m["content"] for m in messages)

    def test_turn_refreshes_the_summary_in_the_background(
        self,
        client,
        long_conversation,
        chat_router,
        summary_router,
        django_capture_on_commit_callbacks,
    ):
        with django_capture_on_commit_callbacks(execute=True) as callbacks:
            response = client.post(
                "/api/assistant/chat/",
                {"message": "Et maintenant ?", "conversation_id": long_conversation.pk},
                format="json",
            )

        assert response.status_code == 200
        assert len(callbacks) == 1
        long_conversation.refresh_from_db()
        assert long_conversation.summary == "Recap."
        assert long_conversation.summary_through is not None

    def test_summary_failure_leaves_the_turn_working(
        self,
        client,
        long_conversation,
        chat_router,
        summary_router,
        django_capture_on_commit_callbacks,
    ):
        summary_router.generate.side_effect = RuntimeError("pool exhausted")

        with django_capture_on_commit_callbacks(execute=True):
            response = client.post(
                "/api/assistant/chat/",
                {"message": "Et maintenant ?", "conversation_id": long_conversation.pk},
                format="json",
            )

        summary_router.generate.assert_called_once()
        assert response.status_code == 200
        assert response.data["reply"] == "D'accord."
        long_conversation.refresh_from_db()
        assert long_conversation.summary == ""

    def test_broken_summary_queue_leaves_the_turn_working(
        self, client, long_conversation, chat_router, django_capture_on_commit_callbacks
    ):
        with (
            patch("apps.assistant.summary.send_summary_task", side_effect=RuntimeError("down")),
            django_capture_on_commit_callbacks(execute=True),
        ):
            response = client.post(
                "/api/assistant/chat/",
                {"message": "Et maintenant ?", "conversation_id": long_conversation.pk},
                format="json",
            )

        assert response.status_code == 200


@pytest.mark.django_db
class TestVoiceChat:
    @patch("apps.assistant.views.get_or_create_audio")
    @patch("apps.assistant.views.GroqWhisperProvider")
    def test_long_conversation_sends_a_bounded_history(
        self, stt_cls, tts, client, long_conversation, chat_router, summary_router
    ):
        stt_cls.return_value.transcribe.return_value = STTResult(
            transcription="Bonjour encore", provider="groq_whisper", language="fr"
        )
        tts.return_value.audio_file.url = "/media/audio/x.mp3"
        long_conversation.summary = "Spoken recap."
        long_conversation.summary_through = (
            Message.objects.filter(conversation=long_conversation).order_by("pk").first().pk
        )
        long_conversation.save()

        response = client.post(
            "/api/assistant/voice-chat/",
            {
                "audio": SimpleUploadedFile("v.webm", b"x", content_type="audio/webm"),
                "conversation_id": long_conversation.pk,
            },
            format="multipart",
        )

        assert response.status_code == 200
        messages, system_prompt = sent(chat_router)
        assert tokens(messages) <= 6000
        assert messages[-1] == {"role": "user", "content": "Bonjour encore"}
        assert "Spoken recap." in system_prompt


@pytest.mark.django_db(transaction=True)
class TestBotChat:
    @pytest.mark.asyncio
    async def test_long_conversation_sends_a_bounded_history(self, summary_router):
        from asgiref.sync import sync_to_async

        from apps.bot.handlers.chat import chat_message, chat_start
        from apps.bot.tests.test_chat import make_context, make_update

        router = MagicMock()
        router.generate.return_value = REPLY
        context = make_context()
        with patch("apps.bot.handlers.chat.create_llm_router", return_value=router):
            await chat_start(make_update("/chat"), context)

            @sync_to_async
            def fill():
                conversation = Conversation.objects.get(pk=context.user_data["conversation_id"])
                rows = []
                for i in range(150):
                    rows.append(Message(conversation=conversation, role="user", content="a" * 400))
                    rows.append(
                        Message(conversation=conversation, role="assistant", content="b" * 400)
                    )
                Message.objects.bulk_create(rows)
                first = Message.objects.filter(conversation=conversation).order_by("pk").first()
                conversation.summary = "Bot recap."
                conversation.summary_through = first.pk
                conversation.save()

            await fill()
            update = make_update("Salut")
            update.message.reply_text = AsyncMock()
            await chat_message(update, context)

        messages, system_prompt = sent(router)
        assert tokens(messages) <= 6000
        assert messages[-1] == {"role": "user", "content": "Salut"}
        assert "Bot recap." in system_prompt
