import asyncio
import io
import logging

from django.core.files.base import ContentFile
from telegram import Chat, Update
from telegram.ext import (
    CommandHandler,
    ContextTypes,
    ConversationHandler,
    MessageHandler,
    filters,
)

from apps.assistant.engine import Picture, Turn, prepare, send, store
from apps.assistant.level import read_aloud
from apps.assistant.models import Conversation
from apps.assistant.pictures import keeping_picture
from apps.bot.handlers.common import reply_long
from apps.bot.handlers.start import get_or_create_telegram_user
from apps.bot.threads import db_sync_to_async, db_worker
from services.stt.groq_whisper import GroqWhisperProvider
from services.tts.service import get_or_create_audio, speakable

logger = logging.getLogger(__name__)

# Conversation states
CHATTING = 0

CHAT_LOST = "Chat session lost. Use /chat to start a new one."


def _create_conversation(user):
    """Create a new Conversation (sync ORM call)."""
    return Conversation.objects.create(
        user=user,
        title="Telegram chat",
        context="telegram",
    )


def _open_chats(context) -> dict:
    """The open conversation of each Telegram chat, by chat id. ``user_data`` is one for all
    the chats of a person, in private and in groups."""
    return context.user_data.setdefault("open_chats", {})


def _get_conversation(open_chat, telegram_id):
    """The learner's conversation with its user, or None when either is gone or the account is
    not linked to this Telegram account (sync ORM call)."""
    return (
        Conversation.objects.select_related("user")
        .filter(
            pk=open_chat["conversation_id"],
            user_id=open_chat["user_id"],
            user__telegram_id=telegram_id,
        )
        .first()
    )


@db_worker
def _send_sync(prepared):
    return send(prepared)


def _store(prepared, reply):
    """Store the turn, with its photo if it has one (sync ORM call). Raises
    Conversation.DoesNotExist, and stores nothing, when the conversation was deleted while the
    AI was answering."""
    turn = prepared.turn

    with keeping_picture() as keep:

        def also(_said, answer):
            # Looked up here, after the messages were written: the lock on the row
            # (PostgreSQL) or on the whole database (SQLite) keeps the conversation until the
            # commit. Without this the commit would fail, as foreign keys are checked there.
            Conversation.objects.select_for_update(no_key=True).get(pk=turn.conversation.pk)
            if turn.picture is not None:
                keep(
                    user=turn.user,
                    conversation=turn.conversation,
                    image_file=ContentFile(turn.picture.data, name="telegram_photo.jpg"),
                    question=turn.asked,
                    ai_response=answer.content,
                )

        return store(prepared, reply, also=also)


def _transcribe(audio_bytes, language):
    audio_io = io.BytesIO(audio_bytes)
    audio_io.name = "voice.ogg"
    return GroqWhisperProvider().transcribe(audio_file=audio_io, language=language)


async def _download_telegram_file(file_obj):
    """Download a file from Telegram and return (bytes, mime_type)."""
    byte_array = await file_obj.download_as_bytearray()
    return bytes(byte_array), "image/jpeg"


async def chat_start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    """Handle /chat, start an AI conversation."""
    tg_user = update.effective_user
    user, _ = await db_sync_to_async(get_or_create_telegram_user)(
        telegram_id=tg_user.id,
        first_name=tg_user.first_name or "",
    )

    conversation = await db_sync_to_async(_create_conversation)(user)

    _open_chats(context)[update.effective_chat.id] = {
        "conversation_id": conversation.id,
        "user_id": user.id,
    }

    await update.message.reply_text(
        "AI chat started! Send me messages in French and I'll help you practice.\n"
        "You can also send photos or voice messages!\n"
        "Use /endchat to end the conversation."
    )

    return CHATTING


async def _open_conversation(update, context) -> Conversation | None:
    """The conversation this message belongs to. None: the learner was told there is none."""
    open_chat = _open_chats(context).get(update.effective_chat.id)
    if open_chat is None:
        await update.message.reply_text("No active chat. Use /chat to start one.")
        return None
    conversation = await db_sync_to_async(_get_conversation)(open_chat, update.effective_user.id)
    if conversation is None:
        await update.message.reply_text(CHAT_LOST)
    return conversation


def _in_private(update) -> bool:
    """Whether only the learner reads the answer. Elsewhere, as in a group, the tutor answers
    without their notes and documents."""
    return update.effective_chat.type == Chat.PRIVATE


async def _take_turn(update, turn: Turn, *, unavailable: str, spoken: bool = False) -> int:
    """Answer one turn with the chat engine: the rows on the bot's database thread, the AI call
    on a thread of its own. A reply that fails stores nothing, and the learner reads
    ``unavailable``. ``spoken`` sends the reply as a voice message too."""
    prepared = await db_sync_to_async(prepare)(turn)
    try:
        reply = await asyncio.to_thread(_send_sync, prepared)
    except Exception as exc:
        logger.error("The AI's reply in a Telegram chat failed: %s", type(exc).__name__)
        await update.message.reply_text(unavailable)
        return CHATTING

    try:
        await db_sync_to_async(_store)(prepared, reply)
    except Conversation.DoesNotExist:
        await update.message.reply_text(CHAT_LOST)
        return ConversationHandler.END

    if spoken:
        await _speak(update, reply.prose, turn.user)
    await reply_long(update.message, reply.prose)
    return CHATTING


async def _speak(update, text: str, user) -> None:
    """Send the reply as a voice message. Never raises: the text is sent after it."""
    try:
        # The level as in the prompt: Telegram has no choice of its own.
        heard = await db_sync_to_async(read_aloud)(user, text)
        clip = await db_sync_to_async(get_or_create_audio)(
            text=speakable(heard), language=user.target_language
        )
        with open(clip.audio_file.path, "rb") as audio_file:
            await update.message.reply_voice(voice=audio_file)
    except Exception as exc:
        # The type only: a provider error can quote the text it was given.
        logger.warning("TTS failed in Telegram voice chat: %s", type(exc).__name__)


async def chat_message(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    """Handle a user message during an AI chat session."""
    conversation = await _open_conversation(update, context)
    if conversation is None:
        return ConversationHandler.END

    turn = Turn(
        user=conversation.user,
        conversation=conversation,
        said=update.message.text,
        cards=False,
        level_choice=False,
        knows_learner=_in_private(update),
    )
    return await _take_turn(
        update,
        turn,
        unavailable=(
            "Sorry, the AI assistant is temporarily unavailable. Please try again in a moment."
        ),
    )


async def chat_photo(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    """Handle a photo message during an AI chat session -- image query."""
    conversation = await _open_conversation(update, context)
    if conversation is None:
        return ConversationHandler.END

    await update.message.reply_text("Analyzing your image...")

    # Download the largest photo
    file_obj = await update.message.photo[-1].get_file()
    image_data, mime_type = await _download_telegram_file(file_obj)

    caption = update.message.caption or ""
    turn = Turn(
        user=conversation.user,
        conversation=conversation,
        said=f"[Image] {caption}" if caption else "[Image uploaded]",
        asked=caption,
        picture=Picture(image_data, mime_type),
        cards=False,
        level_choice=False,
        knows_learner=_in_private(update),
    )
    return await _take_turn(
        update, turn, unavailable="Sorry, image analysis is temporarily unavailable."
    )


async def chat_voice(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    """Handle a voice message during an AI chat session -- STT + LLM + TTS."""
    conversation = await _open_conversation(update, context)
    if conversation is None:
        return ConversationHandler.END
    user = conversation.user

    # Download voice file
    file_obj = await update.message.voice.get_file()
    audio_bytes = await file_obj.download_as_bytearray()

    # Speech in and out uses the learner's target language
    try:
        stt_result = await asyncio.to_thread(_transcribe, bytes(audio_bytes), user.target_language)
    except Exception as exc:
        logger.error("STT failed in Telegram voice chat: %s", type(exc).__name__)
        await update.message.reply_text("Sorry, I couldn't understand the audio. Please try again.")
        return CHATTING

    user_text = stt_result.transcription
    if not user_text.strip():
        await update.message.reply_text("I couldn't hear any words. Please try again.")
        return CHATTING
    await update.message.reply_text(f'I heard: "{user_text}"')

    turn = Turn(
        user=user,
        conversation=conversation,
        said=user_text,
        cards=False,
        level_choice=False,
        knows_learner=_in_private(update),
    )
    return await _take_turn(
        update,
        turn,
        unavailable="Sorry, the AI assistant is temporarily unavailable.",
        spoken=True,
    )


async def chat_end(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    """Handle /endchat, end the AI conversation of this Telegram chat."""
    _open_chats(context).pop(update.effective_chat.id, None)
    await update.message.reply_text("Chat ended. Use /chat to start a new conversation!")
    return ConversationHandler.END


def chat_conversation_handler() -> ConversationHandler:
    """Build the ConversationHandler for the /chat flow."""
    return ConversationHandler(
        entry_points=[CommandHandler("chat", chat_start)],
        states={
            CHATTING: [
                MessageHandler(filters.TEXT & ~filters.COMMAND, chat_message),
                MessageHandler(filters.PHOTO, chat_photo),
                MessageHandler(filters.VOICE, chat_voice),
            ],
        },
        fallbacks=[CommandHandler("endchat", chat_end)],
    )
