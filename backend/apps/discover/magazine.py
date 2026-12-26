"""The magazine of the News page: timeless background articles from data/journal_fr.json.

They fill every topic when the RSS articles have expired. Each is a French news card without
an expiry date or a source, written by AI for Lingaru, and carries its slug in
content_json["magazine_slug"]: the slug finds the card again (seed_journal_fr) and tells it
from real news. Unread news comes first, then unread magazine articles, then what was read.
"""

import re
from pathlib import Path

from django.conf import settings
from django.db import models
from django.db.models import Case, IntegerField, Q, Value, When

from .models import NEWS_TOPIC_SLUGS, DiscoverCard

MAGAZINE_FILE = Path(settings.BASE_DIR).parent / "data" / "journal_fr.json"
MAGAZINE_KEY = "magazine_slug"
MAGAZINE_TOPICS = NEWS_TOPIC_SLUGS - {"misc"}
MAGAZINE = Q(**{f"content_json__{MAGAZINE_KEY}__isnull": False})
REAL_NEWS = Q(**{f"content_json__{MAGAZINE_KEY}__isnull": True})

CEFR = ("A1", "A2", "B1", "B2", "C1", "C2")

# The lists of an entry: the keys of their items and how many items there may be.
LISTS = {
    "vocabulary": ({"french", "english", "pos", "example_fr"}, 6, 8),
    "expressions": ({"fr", "en", "note"}, 2, 4),
    "grammar_points": ({"title", "explanation", "example_fr"}, 1, 2),
}
TEXTS = ("slug", "topic", "level", "title", "summary", "article_fr", "article_en")
CONTENT_KEYS = ("article_fr", "article_en", *LISTS)


def is_magazine(card) -> bool:
    return bool((card.content_json or {}).get(MAGAZINE_KEY))


# Reading


def order_news(cards, level: str):
    """Unseen before seen; in each, real news (the newest first), then the magazine (nearest
    the learner's level first, then the latest loaded; one load keeps the file's order).

    `cards` carries the `seen` annotation."""
    at = CEFR.index(level)
    gaps = [
        When(MAGAZINE & Q(level=other), then=Value(abs(i - at))) for i, other in enumerate(CEFR)
    ]
    return cards.annotate(
        from_magazine=Case(
            When(MAGAZINE, then=Value(1)), default=Value(0), output_field=IntegerField()
        ),
        level_gap=Case(*gaps, default=Value(0), output_field=IntegerField()),
    ).order_by("seen", "from_magazine", "level_gap", "-generated_at", "pk")


def nearest_level(cards, level: str):
    """The cards of the queryset at the level nearest `level` (both, when two are as near)."""
    at = CEFR.index(level)
    found = {lv for lv in cards.order_by().values_list("level", flat=True).distinct() if lv in CEFR}
    if not found:
        return cards
    nearest = min(abs(CEFR.index(lv) - at) for lv in found)
    return cards.filter(level__in=[lv for lv in found if abs(CEFR.index(lv) - at) == nearest])


# Checking and loading


def _is_text(value) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _occurs(phrase: str, text: str) -> bool:
    """Whether the article holds the phrase as whole words, as the page marks it (markWords)."""
    return bool(re.search(rf"(?<!\w){re.escape(phrase)}(?!\w)", text, re.IGNORECASE))


def entry_errors(entry) -> list[str]:
    """What is wrong with one entry of the file, in words."""
    if not isinstance(entry, dict):
        return ["is not an object"]
    keys = {*TEXTS, *LISTS}
    if set(entry) != keys:
        return [f"has missing or unknown keys: {', '.join(sorted(map(str, set(entry) ^ keys)))}"]
    errors = [f"{key} is not a text" for key in TEXTS if not _is_text(entry[key])]
    for key, (fields, low, high) in LISTS.items():
        items = entry[key]
        if not isinstance(items, list) or not low <= len(items) <= high:
            errors.append(f"{key} is not a list of {low} to {high}")
        elif not all(
            isinstance(item, dict) and set(item) == fields and all(map(_is_text, item.values()))
            for item in items
        ):
            errors.append(f"{key} has an item without exactly {', '.join(sorted(fields))}")
    if errors:
        return errors

    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", entry["slug"]):
        errors.append("slug is not a slug")
    if entry["topic"] not in MAGAZINE_TOPICS:
        errors.append(f"unknown topic {entry['topic']!r}")
    if entry["level"] not in CEFR:
        errors.append(f"unknown level {entry['level']!r}")
    if len(entry["title"]) > DiscoverCard._meta.get_field("title").max_length:
        errors.append("title is too long")
    if re.search("[\u2013\u2014]", str(entry)):
        errors.append("holds an en dash or an em dash")
    phrases = [v["french"] for v in entry["vocabulary"]] + [e["fr"] for e in entry["expressions"]]
    errors += [
        f"{p!r} is not in the article" for p in phrases if not _occurs(p, entry["article_fr"])
    ]
    return errors


def file_errors(entries) -> list[str]:
    """What is wrong with the file's entries, each error with the slug or place it is about."""
    if not isinstance(entries, list) or not entries:
        return ["'entries' must be a non-empty list"]
    errors, slugs = [], set()
    for number, entry in enumerate(entries, 1):
        slug = entry.get("slug") if isinstance(entry, dict) else None
        name = slug if isinstance(slug, str) else f"entry {number}"
        errors += [f"{name}: {error}" for error in entry_errors(entry)]
        if isinstance(slug, str):
            if slug in slugs:
                errors.append(f"{name}: the slug is used twice")
            slugs.add(slug)
    return errors


def card_values(entry: dict) -> dict:
    """The fields of the card that an entry decides."""
    return {
        "title": entry["title"],
        "summary": entry["summary"],
        "topic": entry["topic"],
        "level": entry["level"],
        "source_url": None,
        "expires_at": None,
        "content_json": {
            MAGAZINE_KEY: entry["slug"],
            **{key: entry[key] for key in CONTENT_KEYS},
        },
    }


def magazine_cards() -> models.QuerySet:
    return DiscoverCard.objects.filter(MAGAZINE, type="news", language="fr")
