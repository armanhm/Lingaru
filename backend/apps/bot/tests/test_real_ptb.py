"""Real python-telegram-bot objects, no network.

The handler tests mock Update and Message, so a PTB release that renames or
removes an argument we pass would still pass them. These build the real
Application and send through real Message and CallbackQuery methods into an
autospecced bot, which rejects any argument its real signature does not take.
"""

import io
from datetime import UTC, datetime
from unittest.mock import create_autospec

import pytest
from django.test import override_settings
from telegram import CallbackQuery, Chat, File, InlineKeyboardButton, InlineKeyboardMarkup, Message
from telegram import User as TGUser
from telegram.ext import CommandHandler, ConversationHandler, ExtBot

from apps.bot.bot import create_bot_application
from apps.bot.handlers.chat import _download_telegram_file
from apps.bot.handlers.common import HTML, reply_long

LEARNER = TGUser(id=4242, first_name="Tester", is_bot=False)


@pytest.fixture
def bot():
    return create_autospec(ExtBot, instance=True)


def _message(bot):
    message = Message(
        message_id=1,
        date=datetime.now(UTC),
        chat=Chat(id=4242, type=Chat.PRIVATE),
        from_user=LEARNER,
    )
    message.set_bot(bot)
    message.chat.set_bot(bot)
    return message


@override_settings(TELEGRAM_BOT_TOKEN="123456:not-a-real-token")
def test_the_application_builds_with_every_handler():
    application = create_bot_application()
    handlers = application.handlers[0]
    commands = sorted(
        command
        for handler in handlers
        if isinstance(handler, CommandHandler)
        for command in handler.commands
    )
    assert commands == ["agents", "daily", "help", "news", "start", "stats", "upload", "word"]
    conversations = [handler for handler in handlers if isinstance(handler, ConversationHandler)]
    assert len(conversations) == 4
    assert len(application.error_handlers) == 1


@pytest.mark.asyncio
async def test_long_html_reply_with_link_previews_goes_through_the_real_message(bot):
    # The arguments /news passes.
    await reply_long(_message(bot), "a\n" * 4000, parse_mode=HTML, disable_web_page_preview=False)
    assert bot.send_message.await_count == 2
    sent = bot.send_message.await_args.kwargs
    assert sent["chat_id"] == 4242
    assert sent["parse_mode"] == HTML


@pytest.mark.asyncio
async def test_reply_with_an_inline_keyboard_goes_through_the_real_message(bot):
    keyboard = InlineKeyboardMarkup([[InlineKeyboardButton("Tutor", callback_data="agent:tutor")]])
    await _message(bot).reply_text("pick one", parse_mode=HTML, reply_markup=keyboard)
    assert bot.send_message.await_args.kwargs["reply_markup"] == keyboard


@pytest.mark.asyncio
async def test_audio_and_voice_replies_go_through_the_real_message(bot):
    message = _message(bot)
    await message.reply_audio(audio=io.BytesIO(b"ID3"))
    await message.reply_voice(voice=io.BytesIO(b"OggS"))
    await message.chat.send_action("typing")
    assert bot.send_audio.await_count == 1
    assert bot.send_voice.await_count == 1
    assert bot.send_chat_action.await_args.kwargs["action"] == "typing"


@pytest.mark.asyncio
async def test_callback_query_answer_and_edit_go_through_the_real_query(bot):
    query = CallbackQuery(
        id="q1", from_user=LEARNER, chat_instance="c1", data="agent:tutor", message=_message(bot)
    )
    query.set_bot(bot)
    await query.answer()
    await query.edit_message_text("<b>Tutor</b>, send me the text.", parse_mode=HTML)
    assert bot.answer_callback_query.await_count == 1
    assert bot.edit_message_text.await_args.kwargs["parse_mode"] == HTML


@pytest.mark.asyncio
async def test_downloading_a_telegram_file_returns_its_bytes(tmp_path):
    photo = tmp_path / "photo.jpg"
    photo.write_bytes(b"\xff\xd8 not really a jpeg")
    file_obj = File(file_id="f1", file_unique_id="u1", file_path=str(photo))
    assert await _download_telegram_file(file_obj) == (b"\xff\xd8 not really a jpeg", "image/jpeg")
