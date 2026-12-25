import logging

from telegram import Update
from telegram.ext import ContextTypes

from apps.bot.handlers.common import HTML, esc, italic
from apps.bot.handlers.start import get_or_create_telegram_user
from apps.bot.threads import db_sync_to_async
from apps.content.models import Vocabulary
from apps.core.sampling import random_row
from services.tts.service import get_or_create_audio

logger = logging.getLogger(__name__)


def get_random_vocabulary(language: str):
    """Return a random Vocabulary item in the language, or None if there is none."""
    return random_row(Vocabulary.objects.filter(language=language))


def learned_and_meaning(vocab) -> tuple[str, str]:
    """The word learned and its meaning: an English row keeps its word in `english`."""
    if vocab.language == "en":
        return vocab.english, vocab.french
    return vocab.french, vocab.english


async def word_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    """Handle the /word command, send a random vocabulary item."""
    tg_user = update.effective_user
    user, _ = await db_sync_to_async(get_or_create_telegram_user)(
        telegram_id=tg_user.id,
        first_name=tg_user.first_name or "",
    )
    vocab = await db_sync_to_async(get_random_vocabulary)(user.target_language)

    if vocab is None:
        await update.message.reply_text("No vocabulary items available yet. Check back later!")
        return

    learned, meaning = learned_and_meaning(vocab)
    parts = [
        f"<b>{esc(learned)}</b>, {esc(meaning)}",
    ]
    if vocab.pronunciation:
        parts.append(f"Pronunciation: {esc(vocab.pronunciation)}")
    if vocab.part_of_speech:
        parts.append(f"Part of speech: {esc(vocab.part_of_speech)}")
    if vocab.gender and vocab.gender != "a":
        gender_map = {"m": "masculine", "f": "feminine", "n": "neutral"}
        parts.append(f"Gender: {esc(gender_map.get(vocab.gender, vocab.gender))}")
    if vocab.example_sentence:
        parts.append("\nExample: " + italic(vocab.example_sentence))

    message = "\n".join(parts)
    await update.message.reply_text(message, parse_mode=HTML)

    # Send audio of the word learned (TTS + ORM both sync, wrap them)
    try:
        clip = await db_sync_to_async(get_or_create_audio)(text=learned, language=vocab.language)
        audio_path = clip.audio_file.path
        with open(audio_path, "rb") as audio_file:
            await update.message.reply_audio(audio=audio_file)
    except Exception as exc:
        logger.warning("Failed to send audio for /word: %s", type(exc).__name__)
