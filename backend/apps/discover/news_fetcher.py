"""Real-news fetch + LLM-rewrite pipeline for the News surface.

Pipeline
  1. fetch_real_news(), for each RSS source: parse, dedupe by source_url,
     return a list of fresh items not already saved as DiscoverCard rows.
  2. adapt_news_for_learners(), for each fresh item, send headline +
     summary to the LLM and ask for a B1-B2 rewrite + vocab + expressions
     + grammar_points JSON. Save as a DiscoverCard.

Both functions are pure helpers, they don't run on a schedule on their
own. The scheduler lives in apps/discover/tasks.py (Celery).
"""

from __future__ import annotations

import logging
import random
import re
from datetime import UTC, datetime, timedelta
from typing import Optional
from urllib.parse import urlparse

from django.utils import timezone

from apps.discover.models import NEWS_TOPIC_SLUGS, DiscoverCard
from apps.discover.sources import RSS_SOURCES
from config.logging_setup import without_text
from services.llm.factory import create_llm_router
from services.llm.json_reply import JsonReplyError, is_json_reply, parse_json_reply

logger = logging.getLogger(__name__)


# ── Tunables ────────────────────────────────────────────────────────
NEWS_CARD_LIFETIME_DAYS = 7
MAX_ITEMS_PER_SOURCE_DEFAULT = 1
MAX_ITEMS_PREFERRED_SOURCE = 3  # RFI is "preferred" → fetch more
SUMMARY_TRIM_CHARS = 1200  # cap text we send to the LLM
CEFR_LEVELS = frozenset({"A1", "A2", "B1", "B2", "C1", "C2"})


# ── RSS fetch ───────────────────────────────────────────────────────


def _strip_html(value: str) -> str:
    if not value:
        return ""
    text = re.sub(r"<[^>]+>", "", value)
    return re.sub(r"\s+", " ", text).strip()


def _domain_of(url: str) -> str:
    try:
        netloc = urlparse(url).netloc
        return netloc[4:] if netloc.startswith("www.") else netloc
    except Exception:
        return ""


_URL_CHUNK = 500  # stays under SQLite's bound-variable limit


def _existing_source_urls(urls) -> set[str]:
    """The given source URLs that are already saved as news cards.

    Only the candidates are looked up (an indexed ``IN`` query, in chunks),
    so the cost does not grow with the number of stored articles.
    """
    wanted = sorted({u for u in urls if u})
    found: set[str] = set()
    for start in range(0, len(wanted), _URL_CHUNK):
        chunk = wanted[start : start + _URL_CHUNK]
        found.update(
            DiscoverCard.objects.filter(type="news", source_url__in=chunk)
            .order_by()
            .values_list("source_url", flat=True)
        )
    return found


def fetch_real_news(
    sources: Optional[list[dict]] = None,
    limit_per_source: Optional[int] = None,
) -> list[dict]:
    """Walk each RSS source, return a flat list of fresh items.

    Each item is a dict:
      {
        "source_id":   str,   # the RSS_SOURCES["id"]
        "source_name": str,   # display name
        "language":    str,   # the learners the source serves ("fr", "en")
        "topic":       str,   # default topic from the source
        "level":       str,   # rough CEFR difficulty hint
        "title":       str,   # raw headline from the feed
        "summary":     str,   # raw summary (HTML stripped)
        "source_url":  str,   # canonical link to the original article
        "published":   datetime | None,
      }
    """
    import feedparser

    sources = sources or RSS_SOURCES
    seen: set[str] = set()
    out: list[dict] = []

    for src in sources:
        per_source = (
            limit_per_source
            if limit_per_source is not None
            else (
                MAX_ITEMS_PREFERRED_SOURCE if src.get("preferred") else MAX_ITEMS_PER_SOURCE_DEFAULT
            )
        )

        try:
            # Some outlets (RFI, France 24) reject the default Python UA
            # with 403 / redirect loops. A normal browser-style UA bypasses this.
            feed = feedparser.parse(
                src["url"],
                request_headers={
                    "User-Agent": (
                        "Mozilla/5.0 (compatible; LingaruBot/1.0; +https://app.armanflower.shop)"
                    ),
                    "Accept": "application/rss+xml, application/xml, text/xml, */*",
                },
            )
        except Exception as exc:
            logger.warning("RSS parse failed for %s: %s", src["id"], exc)
            continue

        if feed.bozo and not feed.entries:
            logger.warning("RSS feed empty/invalid for %s: %s", src["id"], feed.bozo_exception)
            continue

        links = [(e.get("link") or "").strip() for e in feed.entries]
        seen |= _existing_source_urls(link for link in links if link not in seen)

        picked = 0
        for entry in feed.entries:
            if picked >= per_source:
                break
            link = (entry.get("link") or "").strip()
            if not link or link in seen:
                continue

            title = _strip_html(entry.get("title", ""))
            if not title:
                continue

            summary = _strip_html(entry.get("summary") or entry.get("description") or "")

            published = None
            for key in ("published_parsed", "updated_parsed"):
                t = entry.get(key)
                if t:
                    # feedparser normalises these to UTC.
                    try:
                        published = datetime(*t[:6], tzinfo=UTC)
                    except (TypeError, ValueError):
                        pass
                    break

            out.append(
                {
                    "source_id": src["id"],
                    "source_name": src["name"],
                    "language": src.get("language", "fr"),
                    "topic": src.get("topic", "misc"),
                    "level": src.get("level", "B1"),
                    "title": title[:280],
                    "summary": summary[:SUMMARY_TRIM_CHARS],
                    "source_url": link,
                    "published": published,
                }
            )
            seen.add(link)
            picked += 1

        logger.info("RSS %s: picked %d fresh item(s)", src["id"], picked)

    # Light shuffle so a single LLM provider error doesn't always kill the same source
    random.shuffle(out)
    return out


# ── LLM rewrite ─────────────────────────────────────────────────────

ADAPT_SYSTEM_PROMPT = (
    "You rewrite real French news headlines into bite-sized study material "
    "for a B1-B2 French learner. Output ONLY valid JSON (no markdown, no fences) "
    "matching this schema strictly:\n"
    "{\n"
    '  "title": "<French headline, faithful to the original, max 90 chars>",\n'
    '  "summary": "<1-2 sentence English summary>",\n'
    '  "topic": "<one of: politics, sports, culture, economy, science, tech, '
    'society, environ, world>",\n'
    '  "level": "<A2 | B1 | B2>",\n'
    '  "article_fr": "<140-180 word French rewrite at the chosen level, keep '
    "the facts of the original, simplify vocabulary, prefer present/passé "
    'composé where natural>",\n'
    '  "article_en": "<full English translation of the rewrite>",\n'
    '  "vocabulary": [\n'
    '    {"french": "...", "english": "...", "pos": "...", "example_fr": "..."},\n'
    "    ... 6 entries total\n"
    "  ],\n"
    '  "expressions": [\n'
    '    {"fr": "...", "en": "...", "note": "..."},\n'
    "    ... 3 entries total\n"
    "  ],\n"
    '  "grammar_points": [\n'
    '    {"title": "...", "explanation": "...", "example_fr": "..."},\n'
    "    ... 2 entries total\n"
    "  ]\n"
    "}\n"
    "Rules:\n"
    "- Stay faithful to the source. Do not invent quotes or numbers not "
    "present in the headline/summary.\n"
    "- The vocabulary entries must come from your French rewrite, not arbitrary words.\n"
    "- Use the source's default topic if it fits; otherwise pick the closest match.\n"
    "- If the headline is too thin to write a 140-word article, write a "
    "shorter article (60-100 words is fine), quality over length."
)

# For learners of English (French speakers). The keys stay the same as the
# French schema (the News page reads article_en as the text and article_fr
# as its translation for them); example_fr stays a French line.
ADAPT_SYSTEM_PROMPT_EN = (
    "You rewrite real English news headlines into bite-sized study material "
    "for a B1-B2 learner of English whose first language is French. Output ONLY "
    "valid JSON (no markdown, no fences) matching this schema strictly:\n"
    "{\n"
    '  "title": "<English headline, faithful to the original, max 90 chars>",\n'
    '  "summary": "<1-2 sentence French summary>",\n'
    '  "topic": "<one of: politics, sports, culture, economy, science, tech, '
    'society, environ, world>",\n'
    '  "level": "<A2 | B1 | B2>",\n'
    '  "article_en": "<140-180 word English rewrite at the chosen level, keep '
    'the facts of the original, simplify vocabulary>",\n'
    '  "article_fr": "<full French translation of the rewrite>",\n'
    '  "vocabulary": [\n'
    '    {"english": "...", "french": "...", "pos": "...", "example_fr": "<French translation of an example>"},\n'
    "    ... 6 entries total\n"
    "  ],\n"
    '  "expressions": [\n'
    '    {"en": "...", "fr": "...", "note": "..."},\n'
    "    ... 3 entries total\n"
    "  ],\n"
    '  "grammar_points": [\n'
    '    {"title": "...", "explanation": "...", "example_fr": "<French translation of the example>"},\n'
    "    ... 2 entries total\n"
    "  ]\n"
    "}\n"
    "Rules:\n"
    "- Stay faithful to the source. Do not invent quotes or numbers not "
    "present in the headline/summary.\n"
    "- The vocabulary entries must come from your English rewrite, not arbitrary words.\n"
    "- Grammar points are about English grammar, explained in simple English.\n"
    "- Use the source's default topic if it fits; otherwise pick the closest match.\n"
    "- If the headline is too thin to write a 140-word article, write a "
    "shorter article (60-100 words is fine), quality over length."
)

ADAPT_PROMPTS = {
    "fr": (ADAPT_SYSTEM_PROMPT, "French"),
    "en": (ADAPT_SYSTEM_PROMPT_EN, "English"),
}


def adapt_news_for_learners(item: dict) -> Optional[dict]:
    """Send one feed item through the LLM rewrite. Returns the parsed JSON dict
    or None on failure (caller decides whether to fall back / skip)."""

    system_prompt, language_name = ADAPT_PROMPTS.get(item.get("language"), ADAPT_PROMPTS["fr"])
    user_msg = (
        f"Source: {item['source_name']} ({item['source_id']})\n"
        f"Default topic: {item['topic']}\n"
        f"Original headline: {item['title']}\n"
        f"Original summary: {item['summary'] or '(none, work from headline only)'}\n\n"
        f"Rewrite this for a learner of {language_name} per the schema."
    )

    try:
        router = create_llm_router("light", "background", check=is_json_reply)
        response = router.generate(
            messages=[{"role": "user", "content": user_msg}],
            system_prompt=system_prompt,
            json=True,
        )
    except Exception as exc:
        logger.warning("LLM call failed for %s: %s", item["source_id"], type(exc).__name__)
        return None

    try:
        return parse_json_reply(response.content)
    except JsonReplyError as exc:
        # Model output stays out of the logs: its length and the error type only.
        logger.warning(
            "LLM returned unparseable JSON for %s: %s, reply of %d characters",
            item["source_id"],
            type(exc).__name__,
            len(response.content or ""),
        )
        return None


# ── Persist ─────────────────────────────────────────────────────────

TITLE_MAX = DiscoverCard._meta.get_field("title").max_length


def _text(value) -> str:
    return value.strip() if isinstance(value, str) else ""


def _level(*candidates) -> str:
    """The first candidate that is a CEFR level (case and a trailing '+'
    ignored), else B1."""
    for value in candidates:
        level = _text(value)[:2].upper()
        if level in CEFR_LEVELS:
            return level
    return "B1"


def save_adapted_card(item: dict, adapted: dict) -> Optional[DiscoverCard]:
    """Persist the rewritten article as a DiscoverCard with type=news.

    The model's fields are checked: the title is clamped to the column
    (falling back to the headline), the level must be a CEFR level and the
    topic a known slug (else the source's). The feed's published date is
    kept as ISO 8601 in content_json["published_at"].
    """
    if not adapted:
        return None

    topic = adapted.get("topic")
    if not isinstance(topic, str) or topic not in NEWS_TOPIC_SLUGS:
        topic = item.get("topic") or "misc"

    title = _text(adapted.get("title")) or item["title"][:90]
    published = item.get("published")

    now = timezone.now()
    card = DiscoverCard.objects.create(
        type="news",
        title=title[:TITLE_MAX],
        summary=_text(adapted.get("summary")),
        topic=topic,
        level=_level(adapted.get("level"), item.get("level")),
        source_url=item["source_url"],
        content_json={
            "article_fr": adapted.get("article_fr", ""),
            "article_en": adapted.get("article_en", ""),
            "vocabulary": adapted.get("vocabulary", []),
            "expressions": adapted.get("expressions", []),
            "grammar_points": adapted.get("grammar_points", []),
            "source_name": item["source_name"],
            "source_id": item["source_id"],
            "source_domain": _domain_of(item["source_url"]),
            "published_at": published.isoformat() if published else None,
        },
        language=item.get("language", "fr"),
        generated_at=now,
        expires_at=now + timedelta(days=NEWS_CARD_LIFETIME_DAYS),
    )
    return card


# ── Top-level orchestrator ──────────────────────────────────────────


def run_news_pipeline(
    sources: Optional[list[dict]] = None,
    limit_per_source: Optional[int] = None,
    max_total: Optional[int] = None,
) -> tuple[int, int]:
    """Fetch fresh items from RSS, rewrite each via LLM, save as DiscoverCard.

    `max_total` caps the items of each language (French and English sources
    each get up to that many per run). Returns (created_count, skipped_count).
    """
    items = fetch_real_news(sources=sources, limit_per_source=limit_per_source)
    if max_total is not None:
        taken: dict[str, int] = {}
        capped = []
        for item in items:
            language = item.get("language", "fr")
            if taken.get(language, 0) < max_total:
                taken[language] = taken.get(language, 0) + 1
                capped.append(item)
        items = capped

    if not items:
        logger.info("News pipeline: no fresh RSS items to process.")
        return 0, 0

    created = skipped = 0
    for item in items:
        adapted = adapt_news_for_learners(item)
        if not adapted:
            skipped += 1
            continue
        try:
            save_adapted_card(item, adapted)
            created += 1
        except Exception as exc:
            # The row that failed holds the model's reply.
            logger.error(
                "Failed to save adapted card for %s: %s", item["source_id"], without_text(exc)
            )
            skipped += 1

    logger.info("News pipeline finished: %d created, %d skipped", created, skipped)
    return created, skipped
