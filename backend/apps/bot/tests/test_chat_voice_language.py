"""Bot voice chat listens and replies in the learner's target language (issue #80)."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from asgiref.sync import sync_to_async
from telegram.ext import ConversationHandler

from apps.assistant.models import Conversation
from apps.bot.handlers.chat import CHATTING, chat_voice
from apps.bot.tests.helpers import make_context, make_update, open_chat, sent_texts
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
@patch("apps.assistant.engine.create_llm_router")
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
    open_chat(context, conversation.id, user.id, chat_id=6161)

    with patch("builtins.open", MagicMock()):
        assert await chat_voice(update, context) == CHATTING

    assert stt.transcribe.call_args.kwargs["language"] == learner
    mock_tts.assert_called_once_with(text="A reply.", language=learner)


@pytest.mark.django_db(transaction=True)
@pytest.mark.asyncio
@pytest.mark.parametrize("user_id", [None, 999999])
@patch("apps.bot.handlers.chat.get_or_create_audio")
@patch("apps.bot.handlers.chat.GroqWhisperProvider")
async def test_chat_voice_without_a_known_learner_ends_the_chat(mock_stt_cls, mock_tts, user_id):
    _, conversation = await sync_to_async(_learner_and_conversation)("en")
    update, context = _voice_update(), make_context()
    open_chat(context, conversation.id, user_id, chat_id=6161)

    assert await chat_voice(update, context) == ConversationHandler.END

    assert sent_texts(update) == ["Chat session lost. Use /chat to start a new one."]
    mock_stt_cls.assert_not_called()
    mock_tts.assert_not_called()


@patch("services.stt.groq_whisper.Groq")
def test_a_telegram_voice_note_is_sent_as_ogg(groq, settings):
    from apps.bot.handlers.chat import _transcribe

    settings.GROQ_API_KEY = "fake-key"
    create = groq.return_value.audio.transcriptions.create
    create.return_value = "bonjour"

    _transcribe(b"sound", "fr")

    assert create.call_args.kwargs["file"] == ("audio.ogg", b"sound", "audio/ogg")


@pytest.mark.django_db(transaction=True)
@pytest.mark.asyncio
@patch("apps.bot.handlers.chat.get_or_create_audio")
@patch("apps.assistant.engine.create_llm_router")
@patch("apps.bot.handlers.chat.GroqWhisperProvider")
async def test_the_english_in_brackets_is_written_and_not_spoken(
    mock_stt_cls, mock_router, mock_tts
):
    """#127: at A1 the tutor puts the English of a hard word in brackets."""
    user, conversation = await sync_to_async(_learner_and_conversation)("fr")
    user.proficiency_level = "A1"
    await sync_to_async(user.save)(update_fields=["proficiency_level"])
    mock_stt_cls.return_value.transcribe.return_value = STTResult(
        transcription="Bonjour", provider="groq_whisper", language="fr"
    )
    mock_router.return_value.generate.return_value = LLMResponse(
        content="La boulangerie (bakery) est là.", provider="test", tokens_used=1
    )
    mock_tts.return_value.audio_file.path = "/tmp/reply.mp3"
    update, context = _voice_update(), make_context()
    open_chat(context, conversation.id, user.id, chat_id=6161)

    with patch("builtins.open", MagicMock()):
        assert await chat_voice(update, context) == CHATTING

    mock_tts.assert_called_once_with(text="La boulangerie est là.", language="fr")
    assert sent_texts(update)[-1] == "La boulangerie (bakery) est là."
