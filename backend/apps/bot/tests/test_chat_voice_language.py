"""Bot voice chat listens and replies in the learner's target language (issue #80)."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from asgiref.sync import sync_to_async

from apps.assistant.models import Conversation
from apps.bot.handlers.chat import CHATTING, chat_voice
from apps.bot.tests.helpers import make_context, make_update
from services.llm.base import LLMResponse
from services.stt.base import STTResult
from tests.factories import UserFactory


def _learner_and_conversation(language):
    user = UserFactory(target_language=language, telegram_id=6161)
    return user, Conversation.objects.create(user=user, title="Telegram chat", context="telegram")


def _voice_update():
    update = make_update(user_id=6161)
    file_obj = MagicMock()
    file_obj.download_as_bytearray = AsyncMock(return_value=bytearray(b"ogg"))
    update.message.voice.get_file = AsyncMock(return_value=file_obj)
    return update


@pytest.mark.django_db(transaction=True)
@pytest.mark.asyncio
@pytest.mark.parametrize("learner", ["fr", "en"])
@patch("apps.bot.handlers.chat.get_or_create_audio")
@patch("apps.bot.handlers.chat.create_llm_router")
@patch("apps.bot.handlers.chat.GroqWhisperProvider")
async def test_chat_voice_uses_the_learners_language(mock_stt_cls, mock_router, mock_tts, learner):
    user, conversation = await sync_to_async(_learner_and_conversation)(learner)
    stt = MagicMock()
    stt.transcribe.return_value = STTResult(
        transcription="Hello there", provider="groq_whisper", language=learner
    )
    mock_stt_cls.return_value = stt
    mock_router.return_value.generate.return_value = LLMResponse(
        content="A reply.", provider="test", tokens_used=1
    )
    mock_tts.return_value.audio_file.path = "/tmp/reply.mp3"
    update, context = _voice_update(), make_context()
    context.user_data.update(conversation_id=conversation.id, user_id=user.id)

    with patch("builtins.open", MagicMock()):
        assert await chat_voice(update, context) == CHATTING

    assert stt.transcribe.call_args.kwargs["language"] == learner
    mock_tts.assert_called_once_with(text="A reply.", language=learner)
