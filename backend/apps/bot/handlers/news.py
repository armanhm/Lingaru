"""`/news` Telegram command: a real headline in the learner's target language,
rewritten at B1-B2 by the RSS pipeline, or a trivia card when there is no news.

  1. Pick at random among the learner's live news (not expired), preferring
     articles they have not seen, so /news rotates instead of repeating.
  2. Else any news card, then a trivia card, in the same order.
  3. Record the card as seen (as opening it on the web does) and show the
     source attribution and link when there is one.
"""

import logging

from django.db.models import Q
from django.utils import timezone
from telegram import Update
from telegram.ext import ContextTypes

from apps.bot.handlers.common import HTML, esc, esc_attr, italic, reply_long
from apps.bot.handlers.start import get_or_create_telegram_user
from apps.bot.threads import db_sync_to_async
from apps.core.sampling import random_row
from apps.discover.models import DiscoverCard, UserDiscoverHistory

logger = logging.getLogger(__name__)


def get_random_discover_card(language: str, user=None):
    """A random news or trivia DiscoverCard in the language, or None.

    Order: live news, any news, trivia. With a user, each step first
    tries the cards that user has not seen.
    """
    cards = DiscoverCard.objects.filter(language=language)
    news = cards.filter(type="news")
    live = news.filter(Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now()))
    for pool in (live, news, cards.filter(type="trivia")):
        if user is not None:
            card = random_row(pool.exclude(view_history__user=user))
            if card is not None:
                return card
        card = random_row(pool)
        if card is not None:
            return card
    return None


# The empty answer, in the learner's language.
NO_NEWS = {
    "fr": "Pas encore d'article. De nouveaux articles arrivent deux fois par jour, réessaie plus tard.",
    "en": "No news cards yet. New articles arrive twice a day, try again later.",
}


def _mark_seen(user, card) -> None:
    UserDiscoverHistory.objects.get_or_create(user=user, card=card)


def _format_news_card(card) -> str:
    """Format a news-type card for Telegram (HTML; all card text is escaped).

    The learner's language leads: for an English card the English text and
    headwords come first, the French translation second.
    """
    content = card.content_json or {}
    learns_english = card.language == "en"
    parts = [f"<b>{esc(card.title)}</b>"]

    source_name = content.get("source_name")
    if source_name:
        parts.append(italic(source_name))

    text_key, translation_key = (
        ("article_en", "article_fr") if learns_english else ("article_fr", "article_en")
    )
    if content.get(text_key):
        parts.append(f"\n{esc(content[text_key])}")
    if content.get(translation_key):
        parts.append("\n" + italic(content[translation_key]))

    # The RSS pipeline saves under `vocabulary`; older synthetic cards used
    # `key_vocabulary`. Read both so we don't break on legacy rows.
    vocab = content.get("vocabulary") or content.get("key_vocabulary") or []
    if vocab:
        word, meaning = ("english", "french") if learns_english else ("french", "english")
        vocab_lines = [f"  • {esc(v.get(word, ''))}, {esc(v.get(meaning, ''))}" for v in vocab[:5]]
        label = "Vocabulary" if learns_english else "Vocabulaire"
        parts.append(f"\n<b>{label}:</b>\n" + "\n".join(vocab_lines))

    if card.source_url:
        link = "Read the original article" if learns_english else "Lire l'article original"
        parts.append(f'\n<a href="{esc_attr(card.source_url)}">{esc(link)} →</a>')

    return "\n".join(parts)


def _format_trivia_card(card) -> str:
    """Format a trivia-type card for Telegram (HTML; all card text is escaped)."""
    content = card.content_json or {}
    parts = [f"<b>{esc(card.title)}</b>"]

    if content.get("fact_fr"):
        parts.append(f"\n{esc(content['fact_fr'])}")
    if content.get("fact_en"):
        parts.append("\n" + italic(content["fact_en"]))

    return "\n".join(parts)


async def news_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    """Handle the /news command, send the freshest news card in the learner's language."""
    tg_user = update.effective_user
    user, _ = await db_sync_to_async(get_or_create_telegram_user)(
        telegram_id=tg_user.id,
        first_name=tg_user.first_name or "",
    )
    card = await db_sync_to_async(get_random_discover_card)(user.target_language, user=user)

    if card is None:
        await update.message.reply_text(NO_NEWS.get(user.target_language, NO_NEWS["fr"]))
        return

    if card.type == "news":
        text = _format_news_card(card)
    else:
        text = _format_trivia_card(card)

    await reply_long(update.message, text, parse_mode=HTML, disable_web_page_preview=False)
    await db_sync_to_async(_mark_seen)(user, card)
