import logging

from telegram import Update
from telegram.ext import (
    CommandHandler,
    ContextTypes,
    ConversationHandler,
    MessageHandler,
    filters,
)

from apps.bot.handlers.common import HTML, esc, reply_long
from apps.bot.handlers.start import get_or_create_telegram_user
from apps.bot.threads import db_sync_to_async
from apps.content.models import Vocabulary
from apps.core.sampling import random_row
from services.stt.scoring import calculate_accuracy, generate_feedback
from services.tts.service import get_or_create_audio

logger = logging.getLogger(__name__)

# Conversation states
WAITING_FOR_ANSWER = 0


def get_dictation_vocabulary(language: str):
    """Return a random Vocabulary item in the language with an example sentence, or None."""
    return random_row(Vocabulary.objects.filter(language=language).exclude(example_sentence=""))


async def dictation_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    """Handle /dictation, start a dictation exercise."""
    tg_user = update.effective_user
    user, _ = await db_sync_to_async(get_or_create_telegram_user)(
        telegram_id=tg_user.id,
        first_name=tg_user.first_name or "",
    )
    vocab = await db_sync_to_async(get_dictation_vocabulary)(user.target_language)

    if vocab is None:
        await update.message.reply_text(
            "No sentences available for dictation yet. Check back later!"
        )
        return ConversationHandler.END

    sentence = vocab.example_sentence
    clip = await db_sync_to_async(get_or_create_audio)(text=sentence, language=vocab.language)

    # Store the clip ID and expected text in context for later comparison
    context.user_data["dictation_clip_id"] = clip.id
    context.user_data["dictation_expected"] = sentence

    # Send audio file
    audio_path = clip.audio_file.path
    await update.message.reply_text("Listen to the following sentence and type what you hear:")
    with open(audio_path, "rb") as audio_file:
        await update.message.reply_audio(audio=audio_file)

    return WAITING_FOR_ANSWER


async def dictation_answer(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    """Handle the user's typed answer for a dictation exercise."""
    user_text = update.message.text.strip()
    expected = context.user_data.get("dictation_expected", "")

    if not expected:
        await update.message.reply_text("Something went wrong. Try /dictation again.")
        return ConversationHandler.END

    accuracy = calculate_accuracy(expected, user_text)
    feedback = generate_feedback(accuracy, expected, user_text)
    is_correct = accuracy >= 0.9

    emoji = "\u2705" if is_correct else "\u274c"
    parts = [
        f"{emoji} <b>Accuracy: {int(accuracy * 100)}%</b>",
        f"Expected: <i>{esc(expected)}</i>",
        f"You wrote: <i>{esc(user_text)}</i>",
        "",
        esc(feedback),
    ]

    await reply_long(update.message, "\n".join(parts), parse_mode=HTML)

    # Clean up context
    context.user_data.pop("dictation_clip_id", None)
    context.user_data.pop("dictation_expected", None)

    return ConversationHandler.END


async def dictation_cancel(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    """Cancel the dictation exercise."""
    await update.message.reply_text("Dictation cancelled.")
    context.user_data.pop("dictation_clip_id", None)
    context.user_data.pop("dictation_expected", None)
    return ConversationHandler.END


def dictation_conversation_handler() -> ConversationHandler:
    return ConversationHandler(
        entry_points=[CommandHandler("dictation", dictation_command)],
        states={
            WAITING_FOR_ANSWER: [
                MessageHandler(
                    filters.TEXT & ~filters.COMMAND,
                    dictation_answer,
                ),
            ],
        },
        fallbacks=[CommandHandler("cancel", dictation_cancel)],
    )
