import logging

from telegram import Update
from telegram.ext import ContextTypes

from apps.bot.handlers.common import HTML, esc, reply_long
from apps.bot.threads import db_sync_to_async
from apps.progress.daily import DayPlan, day_plan
from apps.users.models import User

logger = logging.getLogger(__name__)

# The most cards one message lists.
LIST_MAX = 10


def _get_user_by_telegram_id(telegram_id: int):
    """Look up a User by telegram_id. Returns None if not found."""
    try:
        return User.objects.get(telegram_id=telegram_id)
    except User.DoesNotExist:
        return None


def _day_plan(user) -> DayPlan:
    """The learner's flashcards left today, with the cards read (the caller is async)."""
    plan = day_plan(user)
    plan.cards  # noqa: B018
    return plan


async def daily_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    """Handle /daily, send the user's flashcards of the day."""
    telegram_id = update.effective_user.id

    user = await db_sync_to_async(_get_user_by_telegram_id)(telegram_id)

    if user is None:
        await update.message.reply_text("You haven't linked your account yet. Use /start first.")
        return

    plan = await db_sync_to_async(_day_plan)(user)

    if plan.finished:
        await update.message.reply_text("No cards left for today. You're all caught up!")
        return

    first = f" Here are the first {LIST_MAX}." if plan.total > LIST_MAX else ""
    lines = [f"{plan.total} card{'' if plan.total == 1 else 's'} for today.{first}\n"]
    for i, card in enumerate(plan.cards[:LIST_MAX], 1):
        lines.append(f"{i}. <b>{esc(card.french_text)}</b>, {esc(card.english_text)}")

    lines.append("\nVisit the app to start your review session.")

    await reply_long(update.message, "\n".join(lines), parse_mode=HTML)
