from unittest.mock import ANY, AsyncMock, MagicMock, patch

import pytest
from telegram import Chat, Update
from telegram import Message as TGMessage
from telegram import User as TGUser

from apps.bot.handlers.chat import (
    CHATTING,
    chat_end,
    chat_message,
    chat_photo,
    chat_start,
)
from services.llm.base import LLMResponse


def make_update(text, user_id=123, first_name="Test", username="testuser"):
    """Create a mock Telegram Update."""
    update = MagicMock(spec=Update)
    update.effective_user = MagicMock(spec=TGUser)
    update.effective_user.id = user_id
    update.effective_user.first_name = first_name
    update.effective_user.username = username
    update.effective_chat.id = user_id
    update.message = MagicMock(spec=TGMessage)
    update.message.text = text
    update.message.reply_text = AsyncMock()
    return update


def make_context():
    """Create a mock context with user_data dict."""
    context = MagicMock()
    context.user_data = {}
    context.args = []
    return context


# Async handler tests reach the ORM through db_sync_to_async, on a thread that is not
# the test's own, so their writes escape a rolled-back test transaction and leak into
# later tests (apps/assistant failed after apps/bot). transaction=True flushes instead.
@pytest.mark.django_db(transaction=True)
class TestChatStart:
    @pytest.mark.asyncio
    async def test_chat_start_sends_welcome(self):
        update = make_update("/chat")
        context = make_context()

        result = await chat_start(update, context)

        assert result == CHATTING
        update.message.reply_text.assert_called_once()
        call_text = update.message.reply_text.call_args[0][0]
        assert "conversation" in call_text.lower() or "chat" in call_text.lower()
        assert context.user_data["open_chats"][123]["conversation_id"]


@pytest.mark.django_db(transaction=True)
class TestChatMessage:
    @pytest.mark.asyncio
    @patch("apps.assistant.engine.create_llm_router")
    async def test_chat_message_gets_ai_response(self, mock_factory):
        mock_router = MagicMock()
        mock_router.generate.return_value = LLMResponse(
            content="Bonjour! Comment allez-vous?",
            provider="gemini",
            tokens_used=20,
        )
        mock_factory.return_value = mock_router

        update = make_update("/chat")
        context = make_context()
        # Start chat first to set up context
        await chat_start(update, context)

        # Now send a message
        update2 = make_update("Bonjour!")
        result = await chat_message(update2, context)

        assert result == CHATTING
        update2.message.reply_text.assert_called_once()
        call_text = update2.message.reply_text.call_args[0][0]
        assert "Bonjour" in call_text

    @pytest.mark.asyncio
    @patch("apps.assistant.engine.create_llm_router")
    async def test_chat_message_handles_llm_error(self, mock_factory):
        mock_router = MagicMock()
        mock_router.generate.side_effect = Exception("API down")
        mock_factory.return_value = mock_router

        update = make_update("/chat")
        context = make_context()
        await chat_start(update, context)

        update2 = make_update("Bonjour!")
        result = await chat_message(update2, context)

        assert result == CHATTING
        call_text = update2.message.reply_text.call_args[0][0]
        assert "sorry" in call_text.lower() or "unavailable" in call_text.lower()


@pytest.mark.django_db(transaction=True)
class TestChatEnd:
    @pytest.mark.asyncio
    async def test_chat_end_cleans_up(self):
        update = make_update("/chat")
        context = make_context()
        await chat_start(update, context)

        update2 = make_update("/endchat")
        from telegram.ext import ConversationHandler

        result = await chat_end(update2, context)

        assert result == ConversationHandler.END
        assert context.user_data["open_chats"] == {}


@pytest.mark.django_db(transaction=True)
class TestChatPool:
    """The bot's turns go to the live share of the pool, a photo to its vision job."""

    @pytest.mark.asyncio
    @patch("apps.assistant.engine.create_llm_router")
    async def test_bot_chat_asks_for_chat_live(self, mock_factory):
        mock_factory.return_value.generate.return_value = LLMResponse(
            content="Salut !", provider="gemini", tokens_used=2
        )
        context = make_context()
        await chat_start(make_update("/chat"), context)

        await chat_message(make_update("Bonjour"), context)

        mock_factory.assert_called_once_with("chat", "live", check=ANY)

    @pytest.mark.asyncio
    @patch("apps.assistant.engine.create_llm_router")
    async def test_bot_photo_asks_for_vision_live(self, mock_factory, settings, tmp_path):
        settings.MEDIA_ROOT = tmp_path
        mock_factory.return_value.generate_with_image.return_value = LLMResponse(
            content="Un menu.", provider="gemini", tokens_used=2
        )
        context = make_context()
        await chat_start(make_update("/chat"), context)
        update = make_update(None)
        update.message.caption = None
        file = MagicMock(download_as_bytearray=AsyncMock(return_value=bytearray(b"image")))
        update.message.photo = [MagicMock(get_file=AsyncMock(return_value=file))]

        await chat_photo(update, context)

        mock_factory.assert_called_once_with("vision", "live", check=ANY)
