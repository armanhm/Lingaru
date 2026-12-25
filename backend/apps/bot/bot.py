import logging

from django.conf import settings
from telegram import Update
from telegram.ext import ApplicationBuilder, CommandHandler, ContextTypes

from apps.bot.handlers.agents import agents_command, agents_conversation_handler
from apps.bot.handlers.chat import chat_conversation_handler
from apps.bot.handlers.daily import daily_command
from apps.bot.handlers.dictation import dictation_conversation_handler
from apps.bot.handlers.help import help_command
from apps.bot.handlers.news import news_command
from apps.bot.handlers.quiz import quiz_conversation_handler
from apps.bot.handlers.start import start_command
from apps.bot.handlers.stats import stats_command
from apps.bot.handlers.upload import upload_command
from apps.bot.handlers.word import word_command
from config.logging_setup import without_text

logger = logging.getLogger(__name__)


def create_bot_application():
    """Build and configure the Telegram bot application."""
    token = settings.TELEGRAM_BOT_TOKEN
    if not token:
        raise RuntimeError(
            "TELEGRAM_BOT_TOKEN is not set. Add it to your .env file or environment variables."
        )

    application = ApplicationBuilder().token(token).build()

    # Register command handlers
    application.add_handler(CommandHandler("start", start_command))
    application.add_handler(CommandHandler("help", help_command))
    application.add_handler(CommandHandler("word", word_command))
    application.add_handler(CommandHandler("stats", stats_command))
    application.add_handler(CommandHandler("news", news_command))
    application.add_handler(CommandHandler("daily", daily_command))
    application.add_handler(CommandHandler("upload", upload_command))
    application.add_handler(CommandHandler("agents", agents_command))
    application.add_handler(quiz_conversation_handler())
    application.add_handler(chat_conversation_handler())
    application.add_handler(dictation_conversation_handler())
    application.add_handler(agents_conversation_handler())
    application.add_error_handler(_log_handler_error)

    logger.info("Telegram bot application configured successfully.")
    return application


async def _log_handler_error(update: object, context: ContextTypes.DEFAULT_TYPE) -> None:
    """Default PTB swallows handler exceptions silently, that's why earlier
    bugs surfaced as 'no response.' Log them instead, with the calls that led
    to them but not their message, which can quote the learner."""
    logger.error(
        "Bot handler raised: update=%s: %s",
        update.update_id if isinstance(update, Update) else type(update).__name__,
        without_text(context.error),
    )
