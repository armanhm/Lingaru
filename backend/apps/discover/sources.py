"""Curated RSS sources for the news pipeline, French and English.

Each source has a `language` (the learners it serves: "fr" or "en") and a
default `topic` (a slug of NEWS_TOPIC_SLUGS). When we pull an item, we use
the source's default topic if the rewrite does not give a valid one.

Every source is used the same way: only the feed's headline and short
summary are read, the model rewrites them for learners, and the card keeps
the `source_url` so the learner can read the original. No article body is
copied.

Notes
- We intentionally favour publicly-available outlets (public broadcasters
  first) with stable RSS endpoints. None of these require authentication.
- "RFI Journal en français facile" is the gold standard for B1 learners ,
  short headlines and accessible vocabulary, already at the right level.
- Topic mapping is best-effort. The LLM rewrite step also returns a
  `topic` field, which wins over the source default if present.
"""

from __future__ import annotations

# Topic slugs (mirror apps.discover.models.DiscoverCard.NEWS_TOPICS)
TOPIC_POLITICS = "politics"
TOPIC_SPORTS = "sports"
TOPIC_CULTURE = "culture"
TOPIC_ECONOMY = "economy"
TOPIC_SCIENCE = "science"
TOPIC_TECH = "tech"
TOPIC_SOCIETY = "society"
TOPIC_ENVIRON = "environ"
TOPIC_WORLD = "world"


# Each entry: id, name, language, default topic, rss url, learner level
# (informational; the LLM rewrite still targets B1-B2), optional preferred.
RSS_SOURCES = [
    # ── Tier 1: General-audience FR news (verified-working feeds) ────
    {
        "id": "francetvinfo-une",
        "name": "France Info · À la une",
        "language": "fr",
        "topic": TOPIC_SOCIETY,
        "url": "https://www.francetvinfo.fr/titres.rss",
        "level": "B2",
        "preferred": True,  # take more items from France Info per cycle
    },
    {
        "id": "lemonde-une",
        "name": "Le Monde · Une",
        "language": "fr",
        "topic": TOPIC_SOCIETY,
        "url": "https://www.lemonde.fr/rss/une.xml",
        "level": "B2",
    },
    {
        "id": "france24-une",
        "name": "France 24 · À la une",
        "language": "fr",
        "topic": TOPIC_WORLD,
        "url": "https://www.france24.com/fr/rss",
        "level": "B2",
    },
    # ── Tier 2: Topical Le Monde feeds (one per topic for coverage) ──
    {
        "id": "lemonde-international",
        "name": "Le Monde · International",
        "language": "fr",
        "topic": TOPIC_WORLD,
        "url": "https://www.lemonde.fr/international/rss_full.xml",
        "level": "B2",
    },
    {
        "id": "lemonde-politique",
        "name": "Le Monde · Politique",
        "language": "fr",
        "topic": TOPIC_POLITICS,
        "url": "https://www.lemonde.fr/politique/rss_full.xml",
        "level": "B2",
    },
    {
        "id": "lemonde-economie",
        "name": "Le Monde · Économie",
        "language": "fr",
        "topic": TOPIC_ECONOMY,
        "url": "https://www.lemonde.fr/economie/rss_full.xml",
        "level": "B2",
    },
    {
        "id": "lemonde-sciences",
        "name": "Le Monde · Sciences",
        "language": "fr",
        "topic": TOPIC_SCIENCE,
        "url": "https://www.lemonde.fr/sciences/rss_full.xml",
        "level": "B2",
    },
    {
        "id": "lemonde-planete",
        "name": "Le Monde · Planète",
        "language": "fr",
        "topic": TOPIC_ENVIRON,
        "url": "https://www.lemonde.fr/planete/rss_full.xml",
        "level": "B2",
    },
    {
        "id": "lemonde-culture",
        "name": "Le Monde · Culture",
        "language": "fr",
        "topic": TOPIC_CULTURE,
        "url": "https://www.lemonde.fr/culture/rss_full.xml",
        "level": "B2",
    },
    {
        "id": "lemonde-pixels",
        "name": "Le Monde · Pixels (Tech)",
        "language": "fr",
        "topic": TOPIC_TECH,
        "url": "https://www.lemonde.fr/pixels/rss_full.xml",
        "level": "B2",
    },
    {
        "id": "lequipe-une",
        "name": "L'Équipe · Toute l'actu",
        "language": "fr",
        "topic": TOPIC_SPORTS,
        "url": "https://dwh.lequipe.fr/api/edito/rss?path=/",
        "level": "B2",
    },
    # ── English sources, for learners of English ─────────────────────
    # Checked by hand on 2026-12-19 (RSS answering, items of the day).
    # VOA Learning English was left out: its feed stopped in March 2025.
    {
        "id": "bbc-world",
        "name": "BBC News · World",
        "language": "en",
        "topic": TOPIC_WORLD,
        "url": "https://feeds.bbci.co.uk/news/world/rss.xml",
        "level": "B2",
        "preferred": True,
    },
    {
        "id": "bbc-science",
        "name": "BBC News · Science & Environment",
        "language": "en",
        "topic": TOPIC_SCIENCE,
        "url": "https://feeds.bbci.co.uk/news/science_and_environment/rss.xml",
        "level": "B2",
    },
    {
        "id": "bbc-technology",
        "name": "BBC News · Technology",
        "language": "en",
        "topic": TOPIC_TECH,
        "url": "https://feeds.bbci.co.uk/news/technology/rss.xml",
        "level": "B2",
    },
    {
        "id": "bbc-culture",
        "name": "BBC News · Entertainment & Arts",
        "language": "en",
        "topic": TOPIC_CULTURE,
        "url": "https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml",
        "level": "B2",
    },
    {
        "id": "npr-news",
        "name": "NPR · News",
        "language": "en",
        "topic": TOPIC_SOCIETY,
        "url": "https://feeds.npr.org/1001/rss.xml",
        "level": "B2",
    },
]


def sources_for(language: str, topic: str | None = None) -> list[dict]:
    """The sources serving learners of `language`; with a topic, the ones
    tagged for it, or all of the language's sources when none is."""
    own = [s for s in RSS_SOURCES if s["language"] == language]
    if not topic:
        return own
    return [s for s in own if s["topic"] == topic] or own


# Languages that have at least one source.
RSS_LANGUAGES = frozenset(s["language"] for s in RSS_SOURCES)
