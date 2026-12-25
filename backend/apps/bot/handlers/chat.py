import asyncio
import io
import logging

from telegram import Update
from telegram.ext import (
    CommandHandler,
    ContextTypes,
    ConversationHandler,
    MessageHandler,
    filters,
)

from apps.assistant.history import build_history
from apps.assistant.models import Conversation, ImageQuery, Message
from apps.assistant.prompt_parts import summary_section
from apps.assistant.summary import queue_summary_if_due
from apps.bot.handlers.common import reply_long
from apps.bot.handlers.start import get_or_create_telegram_user
from apps.bot.threads import db_sync_to_async, db_worker
from apps.core.uploads import create_with_file
from services.llm.factory import create_llm_router
from services.llm.prompts import get_system_prompt
from services.stt.groq_whisper import GroqWhisperProvider
from services.tts.service import get_or_create_audio, speakable

logger = logging.getLogger(__name__)

# Conversation states
CHATTING = 0


def _create_conversation(user):
    """Create a new Conversation (sync ORM call)."""
    return Conversation.objects.create(
        user=user,
        title="Telegram chat",
        context="telegram",
    )


def _get_conversation(conversation_id):
    """Fetch a Conversation by pk (sync ORM call)."""
    return Conversation.objects.get(pk=conversation_id)


def _save_user_message(conversation, text):
    """Save a user message to the conversation (sync ORM call)."""
    Message.objects.create(
        conversation=conversation,
        role="user",
        content=text,
    )


def _save_assistant_message(conversation, content, provider, tokens_used):
    """Save an assistant message to the conversation (sync ORM call)."""
    Message.objects.create(
        conversation=conversation,
        role="assistant",
        content=content,
        provider=provider,
        tokens_used=tokens_used,
    )


def _get_message_history(conversation):
    """The bounded history and rolling summary for the LLM, as on the web (#79) (sync ORM
    call)."""
    return build_history(conversation)


def _system_prompt(language, history):
    """The bot's conversation prompt, with the rolling summary as earlier context."""
    prompt = get_system_prompt(language, "conversation")
    if history.summary:
        prompt = f"{prompt}\n\n{summary_section(history.summary)}"
    return prompt


def _save_image_query(user, conversation, image_data, caption, ai_response):
    """Save an ImageQuery record (sync ORM call)."""
    from django.core.files.base import ContentFile

    image_file = ContentFile(image_data, name="telegram_photo.jpg")
    return create_with_file(
        ImageQuery,
        user=user,
        conversation=conversation,
        image_file=image_file,
        question=caption or "",
        ai_response=ai_response,
    )


@db_worker
def _generate_sync(messages, system_prompt):
    return create_llm_router("chat", "live").generate(
        messages=messages, system_prompt=system_prompt
    )


async def _generate(messages, system_prompt):
    """Run the blocking LLM call in a worker thread so the bot loop stays responsive."""
    return await asyncio.to_thread(_generate_sync, messages, system_prompt)


@db_worker
def _generate_with_image(messages, image_data, mime_type, system_prompt):
    return create_llm_router("vision", "live").generate_with_image(
        messages=messages,
        image_data=image_data,
        image_mime_type=mime_type,
        system_prompt=system_prompt,
    )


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

    context.user_data["conversation_id"] = conversation.id
    context.user_data["user_id"] = user.id

    await update.message.reply_text(
        "AI chat started! Send me messages in French and I'll help you practice.\n"
        "You can also send photos or voice messages!\n"
        "Use /endchat to end the conversation."
    )

    return CHATTING


async def chat_message(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    """Handle a user message during an AI chat session."""
    user_text = update.message.text
    conversation_id = context.user_data.get("conversation_id")

    if not conversation_id:
        await update.message.reply_text("No active chat. Use /chat to start one.")
        return ConversationHandler.END

    try:
        conversation = await db_sync_to_async(_get_conversation)(conversation_id)
    except Conversation.DoesNotExist:
        await update.message.reply_text("Chat session lost. Use /chat to start a new one.")
        return ConversationHandler.END

    # Save user message
    await db_sync_to_async(_save_user_message)(conversation, user_text)

    # Build message history
    history = await db_sync_to_async(_get_message_history)(conversation)

    # Resolve the Django user to get their target language
    from apps.users.models import User

    user = await db_sync_to_async(User.objects.get)(pk=context.user_data.get("user_id"))

    # Call LLM (blocking SDK call, keep it off the event loop)
    try:
        llm_response = await _generate(
            history.messages, _system_prompt(user.target_language, history)
        )
    except Exception as exc:
        logger.error("LLM call failed in Telegram chat: %s", type(exc).__name__)
        await update.message.reply_text(
            "Sorry, the AI assistant is temporarily unavailable. Please try again in a moment."
        )
        return CHATTING

    # Strip any structured-payloads fence, Telegram can't render those.
    # The web app gets the full reply via the assistant API; the bot only
    # needs the prose.
    from apps.assistant.blocks import extract_blocks

    prose, _blocks = extract_blocks(llm_response.content)

    # Save assistant message (persist the cleaned prose)
    await db_sync_to_async(_save_assistant_message)(
        conversation,
        prose,
        llm_response.provider,
        llm_response.tokens_used,
    )
    await db_sync_to_async(queue_summary_if_due)(conversation, history, prose)

    await reply_long(update.message, prose)
    return CHATTING


async def chat_photo(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    """Handle a photo message during an AI chat session -- image query."""
    conversation_id = context.user_data.get("conversation_id")

    if not conversation_id:
        await update.message.reply_text("No active chat. Use /chat to start one.")
        return ConversationHandler.END

    try:
        conversation = await db_sync_to_async(_get_conversation)(conversation_id)
    except Conversation.DoesNotExist:
        await update.message.reply_text("Chat session lost. Use /chat to start a new one.")
        return ConversationHandler.END

    await update.message.reply_text("Analyzing your image...")

    # Download the largest photo
    photo = update.message.photo[-1]
    file_obj = await photo.get_file()
    image_data, mime_type = await _download_telegram_file(file_obj)

    caption = update.message.caption or ""
    messages = []
    if caption:
        messages.append({"role": "user", "content": caption})

    # Resolve the Django user to get their target language
    from apps.users.models import User

    user = await db_sync_to_async(User.objects.get)(pk=context.user_data.get("user_id"))

    try:
        llm_response = await asyncio.to_thread(
            _generate_with_image,
            messages,
            image_data,
            mime_type,
            get_system_prompt(user.target_language, "image_query"),
        )
    except Exception as exc:
        logger.error("Vision LLM failed in Telegram: %s", type(exc).__name__)
        await update.message.reply_text("Sorry, image analysis is temporarily unavailable.")
        return CHATTING

    # Save records
    await db_sync_to_async(_save_image_query)(
        user,
        conversation,
        image_data,
        caption,
        llm_response.content,
    )

    content_label = f"[Image] {caption}" if caption else "[Image uploaded]"
    await db_sync_to_async(_save_user_message)(conversation, content_label)
    await db_sync_to_async(_save_assistant_message)(
        conversation,
        llm_response.content,
        llm_response.provider,
        llm_response.tokens_used,
    )

    await reply_long(update.message, llm_response.content)
    return CHATTING


async def chat_voice(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    """Handle a voice message during an AI chat session -- STT + LLM + TTS."""
    conversation_id = context.user_data.get("conversation_id")

    if not conversation_id:
        await update.message.reply_text("No active chat. Use /chat to start one.")
        return ConversationHandler.END

    try:
        conversation = await db_sync_to_async(_get_conversation)(conversation_id)
    except Conversation.DoesNotExist:
        await update.message.reply_text("Chat session lost. Use /chat to start a new one.")
        return ConversationHandler.END

    # Download voice file
    voice = update.message.voice
    file_obj = await voice.get_file()
    audio_bytes = await file_obj.download_as_bytearray()

    # Resolve the Django user: speech in and out uses their target language
    from apps.users.models import User

    user = await db_sync_to_async(User.objects.filter(pk=context.user_data.get("user_id")).first)()
    if user is None:
        await update.message.reply_text("Chat session lost. Use /chat to start a new one.")
        return ConversationHandler.END

    # STT: transcribe
    try:
        stt_result = await asyncio.to_thread(_transcribe, bytes(audio_bytes), user.target_language)
    except Exception as exc:
        logger.error("STT failed in Telegram voice chat: %s", type(exc).__name__)
        await update.message.reply_text("Sorry, I couldn't understand the audio. Please try again.")
        return CHATTING

    user_text = stt_result.transcription
    await update.message.reply_text(f'I heard: "{user_text}"')

    # Save user message and build history
    await db_sync_to_async(_save_user_message)(conversation, user_text)
    history = await db_sync_to_async(_get_message_history)(conversation)

    # LLM: generate response
    try:
        llm_response = await _generate(
            history.messages, _system_prompt(user.target_language, history)
        )
    except Exception as exc:
        logger.error("LLM failed in Telegram voice chat: %s", type(exc).__name__)
        await update.message.reply_text("Sorry, the AI assistant is temporarily unavailable.")
        return CHATTING

    await db_sync_to_async(_save_assistant_message)(
        conversation,
        llm_response.content,
        llm_response.provider,
        llm_response.tokens_used,
    )
    await db_sync_to_async(queue_summary_if_due)(conversation, history, llm_response.content)

    # TTS: generate audio response
    try:
        clip = await db_sync_to_async(get_or_create_audio)(
            text=speakable(llm_response.content),
            language=user.target_language,
        )
        with open(clip.audio_file.path, "rb") as audio_file:
            await update.message.reply_voice(voice=audio_file)
    except Exception as exc:
        # The type only: a provider error can quote the text it was given.
        logger.warning("TTS failed in Telegram voice chat: %s", type(exc).__name__)

    # Always send text too
    await reply_long(update.message, llm_response.content)
    return CHATTING


async def chat_end(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    """Handle /endchat, end the AI conversation."""
    context.user_data.pop("conversation_id", None)
    context.user_data.pop("user_id", None)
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
