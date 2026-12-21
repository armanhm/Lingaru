"""News cards made on demand (the News page's generate button).

News is RSS only (content plan, Phase 3): every card is a real headline
from a source in the learner's language (sources.py: French and English),
rewritten for learners by news_fetcher. Nothing is
invented. When the feeds have nothing new, or the rewrite fails, no card
is made and the caller shows what it already has.
"""

import logging

from apps.discover import news_fetcher
from apps.discover.models import NEWS_TOPIC_SLUGS, DiscoverCard
from apps.discover.sources import RSS_LANGUAGES, sources_for

logger = logging.getLogger(__name__)


def generate_news_cards(*, language: str, topic=None, count: int = 1) -> list[DiscoverCard]:
    """Up to `count` news cards from fresh RSS items, for `language`.

    Only the language's own sources are read, once, taking up to `count`
    items from each (so a topic with a single source can still fill the
    request). Items are rewritten one by one until `count` cards are saved,
    the items run out, or 2 * count rewrites were tried (a bound on model
    calls). An unknown topic reads every source of the language. Returns []
    for a language with no sources.
    """
    if language not in RSS_LANGUAGES:
        return []
    if not isinstance(topic, str) or topic not in NEWS_TOPIC_SLUGS:
        topic = None

    try:
        items = news_fetcher.fetch_real_news(
            sources=sources_for(language, topic),
            limit_per_source=count,
        )
    except Exception as exc:
        logger.warning("RSS news fetch failed: %s", type(exc).__name__)
        return []

    cards: list[DiscoverCard] = []
    for item in items[: 2 * count]:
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
