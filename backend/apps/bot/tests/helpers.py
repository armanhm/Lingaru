"""Plain helpers shared by the Telegram handler tests: mock updates and contexts."""

from unittest.mock import AsyncMock, MagicMock

from telegram import Chat, Update
from telegram import User as TGUser


def make_update(text="", user_id=4242, chat_type=Chat.PRIVATE):
    update = MagicMock(spec=Update)
    update.effective_chat.type = chat_type
    update.effective_user = MagicMock(spec=TGUser)
    update.effective_user.id = user_id
    update.effective_user.first_name = "Tester"
    update.effective_user.username = "tester"
    update.message = MagicMock()
    update.message.text = text
    update.message.reply_text = AsyncMock()
    update.message.reply_voice = AsyncMock()
    update.message.chat.send_action = AsyncMock()
    return update


def make_context(args=None):
    context = MagicMock()
    context.user_data = {}
    context.args = args or []
    return context


def sent_texts(update):
    return [c.args[0] for c in update.message.reply_text.call_args_list]
