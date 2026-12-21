"""A long bot voice reply is spoken up to the TTS cap; the full text is still
sent (issue #89)."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from asgiref.sync import sync_to_async

from apps.assistant.models import Conversation
from apps.bot.handlers.chat import CHATTING, chat_voice
from apps.bot.tests.helpers import make_context, make_update
from services.llm.base import LLMResponse
from services.stt.base import STTResult
from tests.factories import UserFactory

REPLY = "Short first sentence. " + "Then a much longer second sentence follows. " * 5


def _learner_and_conversation():
    user = UserFactory(target_language="fr", telegram_id=6262)
    return user, Conversation.objects.create(user=user, title="Telegram chat", context="telegram")


@pytest.mark.django_db(transaction=True)
@pytest.mark.asyncio
@patch("apps.bot.handlers.chat.get_or_create_audio")
@patch("apps.bot.handlers.chat.create_llm_router")
@patch("apps.bot.handlers.chat.GroqWhisperProvider")
async def test_a_long_reply_is_spoken_up_to_the_cap(mock_stt_cls, mock_router, mock_tts, settings):
    settings.TTS_MAX_CHARS = 100
    user, conversation = await sync_to_async(_learner_and_conversation)()
    stt = MagicMock()
    stt.transcribe.return_value = STTResult(
        transcription="Hello", provider="groq_whisper", language="fr"
    )
    mock_stt_cls.return_value = stt
    mock_router.return_value.generate.return_value = LLMResponse(
        content=REPLY, provider="test", tokens_used=1
    )
    mock_tts.return_value.audio_file.path = "/tmp/reply.mp3"
    update = make_update(user_id=6262)
    file_obj = MagicMock()
    file_obj.download_as_bytearray = AsyncMock(return_value=bytearray(b"ogg"))
    update.message.voice.get_file = AsyncMock(return_value=file_obj)
    context = make_context()
    context.user_data.update(conversation_id=conversation.id, user_id=user.id)

    with patch("builtins.open", MagicMock()):
        assert await chat_voice(update, context) == CHATTING

    spoken = mock_tts.call_args.kwargs["text"]
    assert len(spoken) <= 100
    assert spoken.endswith(".")
