"""News cards made on demand (the News page's generate button).

News is RSS only (content plan, Phase 3): every card is a real headline
from a French source, rewritten for learners by news_fetcher. Nothing is
invented. When the feeds have nothing new, or the rewrite fails, no card
is made and the caller shows what it already has.
"""

import logging

from apps.discover import news_fetcher
from apps.discover.models import NEWS_TOPIC_SLUGS, DiscoverCard
from apps.discover.sources import sources_for_topic

logger = logging.getLogger(__name__)

# Languages with RSS sources (apps/discover/sources.py is French only).
RSS_LANGUAGES = frozenset({"fr"})


def generate_news_cards(*, language: str, topic=None, count: int = 1) -> list[DiscoverCard]:
    """Up to `count` news cards from fresh RSS items, for `language`.

    The feeds are read once; items are rewritten one by one until `count`
    cards are saved or the items run out. An unknown topic reads every
    source. Returns [] for a language with no sources.
    """
    if language not in RSS_LANGUAGES:
        return []
    if not isinstance(topic, str) or topic not in NEWS_TOPIC_SLUGS:
        topic = None

    try:
        items = news_fetcher.fetch_real_news(
            sources=sources_for_topic(topic) if topic else None,
            limit_per_source=1,
        )
    except Exception as exc:
        logger.warning("RSS news fetch failed: %s", type(exc).__name__)
        return []

    cards: list[DiscoverCard] = []
    for item in items:
        if len(cards) >= count:
            break
        adapted = news_fetcher.adapt_news_for_learners(item)
        if not adapted:
            continue
        try:
            card = news_fetcher.save_adapted_card(item, adapted)
        except Exception as exc:
            logger.warning("Saving a news card failed: %s", type(exc).__name__)
            continue
        if card is not None:
            cards.append(card)
    return cards
