"""Plain helpers shared by the Telegram handler tests: mock updates and contexts."""

from unittest.mock import AsyncMock, MagicMock

from telegram import Chat, Update
from telegram import User as TGUser


def make_update(text="", user_id=4242, chat_type=Chat.PRIVATE, chat_id=None):
    """``chat_id``: a private chat has the id of the user, as on Telegram."""
    update = MagicMock(spec=Update)
    update.effective_chat.type = chat_type
    update.effective_chat.id = user_id if chat_id is None else chat_id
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


def open_chat(context, conversation_id, user_id, chat_id=4242):
    """What /chat leaves in the state of the Telegram chat ``chat_id``."""
    context.user_data["open_chats"] = {
        chat_id: {"conversation_id": conversation_id, "user_id": user_id}
    }


def sent_texts(update):
    return [c.args[0] for c in update.message.reply_text.call_args_list]
