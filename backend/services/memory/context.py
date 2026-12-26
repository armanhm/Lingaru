"""Build the LEARNER CONTEXT block prepended to the assistant's system
prompt on every text-chat turn. Read-only.

Resilience: error handling lives in TWO places, intentionally:

1. The section loop in `_database_sections` (and the profile line in
   `assemble_user_context`) wraps each `_fetch_*` call in try/except.
   This is the load-bearing layer: a failing section is logged at
   WARNING and skipped, the rest of the context still renders.
2. The outer try/except in `assemble_user_context` catches anything that
   blows up outside the section loop (e.g. user object mid-deletion).
   Logged at ERROR, returns "".

We deliberately removed the inner `_safe` decorator on each helper to
avoid double-logging on failures and to keep the per-section helpers
readable. The loop's try/except is the single source of resilience for
section-level errors.

Cache (#87): the sections read from the database are cached per user and
language for CONTEXT_CACHE_SECONDS, under a version that every note and
mistake write bumps while memory is on (apps.memory.signals; not the rows
an account deletion removes), so a new note shows on the next turn. The
profile line reads only the user row already in hand and is rebuilt on
every call. Lessons, mock exams, reviews and grammar mastery may lag by up
to a minute. A cache outage falls back to building the block.
"""

from __future__ import annotations

import logging
import uuid
from datetime import timedelta

from django.core.cache import cache
from django.db.models import F, Window
from django.db.models.functions import RowNumber
from django.utils import timezone

from apps.memory.models import MemoryNote
from apps.users.constants import LANGUAGE_CODES

logger = logging.getLogger(__name__)

# The newest active notes of each category the block lists (#79); the
# composer also caps the whole block (CHAT_LEARNER_CONTEXT_MAX_TOKENS).
MAX_NOTES_PER_CATEGORY = 10
# The note categories the block shows ("other" is kept but not sent).
SHOWN_NOTE_CATEGORIES = ("goal", "preference", "weakness", "background")

# How long a learner's assembled sections are reused (the design's 60 s).
CONTEXT_CACHE_SECONDS = 60
# A version outlives any cached block; a lost version only costs one rebuild.
_VERSION_SECONDS = 24 * 60 * 60


def _version_key(user_id) -> str:
    return f"memory:context:version:{user_id}"


def _sections_key(user_id, language) -> str:
    return f"memory:context:sections:{user_id}:{language}"


def context_cache_keys(user_id) -> list[str]:
    """Every key that holds something of this learner."""
    return [_version_key(user_id), *(_sections_key(user_id, code) for code in LANGUAGE_CODES)]


def bump_context_version(user_id) -> None:
    """Make the next assemble_user_context for this user rebuild its sections."""
    try:
        cache.set(_version_key(user_id), uuid.uuid4().hex, _VERSION_SECONDS)
    except Exception as exc:
        # The cached block then lives out its 60 s at most.
        logger.warning("memory.context version bump failed: %s", type(exc).__name__)


def _load_notes(user) -> dict[str, list[str]]:
    """The newest MAX_NOTES_PER_CATEGORY active notes of each shown category,
    oldest first, in one query."""
    rows = (
        MemoryNote.objects.filter(
            user=user,
            is_active=True,
            language=user.target_language,
            category__in=SHOWN_NOTE_CATEGORIES,
        )
        .annotate(
            newest=Window(
                RowNumber(),
                partition_by=[F("category")],
                order_by=[F("created_at").desc(), F("pk").desc()],
            )
        )
        .filter(newest__lte=MAX_NOTES_PER_CATEGORY)
        .order_by("category", "created_at", "pk")
        .values_list("category", "content")
    )
    by_category: dict[str, list[str]] = {}
    for category, content in rows:
        by_category.setdefault(category, []).append(content)
    return by_category


class _Notes:
    """The learner's notes by category, loaded on first use by whichever section asks."""

    def __init__(self, user):
        self._user = user
        self._by_category: dict[str, list[str]] | None = None

    def __call__(self, category: str) -> list[str]:
        if self._by_category is None:
            self._by_category = _load_notes(self._user)
        return self._by_category.get(category, [])


def _stored_sections(user) -> tuple[str, list[str] | None]:
    """The current version for this user and, if still valid, its cached sections."""
    version_key = _version_key(user.id)
    found = cache.get_many([version_key, _sections_key(user.id, user.target_language)])
    version = found.get(version_key)
    if version is None:
        version = uuid.uuid4().hex
        if not cache.add(version_key, version, _VERSION_SECONDS):
            # Another request set it first.
            version = cache.get(version_key) or version
        return version, None
    stored = found.get(_sections_key(user.id, user.target_language))
    if isinstance(stored, dict) and stored.get("version") == version:
        return version, stored["sections"]
    return version, None


def _database_sections(user) -> tuple[list[str], bool]:
    """Every section read from the database, and whether all of them were built."""
    sections: list[str] = []
    complete = True
    notes = _Notes(user)
    for fn in (
        _fetch_goal_notes,
        _fetch_recent_mistakes,
        _fetch_weakest_topics,
        _fetch_recent_activity,
        _fetch_preference_weakness_background_notes,
    ):
        try:
            result = fn(user, notes)
            if result:
                sections.append(result)
        except Exception as exc:
            complete = False
            logger.warning(
                "memory.context.%s failed: %s",
                getattr(fn, "__name__", repr(fn)),
                type(exc).__name__,
            )
    return sections, complete


def _cached_database_sections(user) -> list[str]:
    """The database sections, from the cache when the learner's version still matches."""
    try:
        version, sections = _stored_sections(user)
    except Exception as exc:
        logger.warning("memory.context cache read failed: %s", type(exc).__name__)
        return _database_sections(user)[0]
    if sections is not None:
        return sections

    sections, complete = _database_sections(user)
    if complete:
        # A section that failed is not kept for a minute; the next turn retries it.
        try:
            cache.set(
                _sections_key(user.id, user.target_language),
                {"version": version, "sections": sections},
                CONTEXT_CACHE_SECONDS,
            )
        except Exception as exc:
            logger.warning("memory.context cache write failed: %s", type(exc).__name__)
    return sections


def assemble_user_context(user) -> str:
    """Return the LEARNER CONTEXT markdown block for `user`, or '' if
    the user has no signal at all or anything went wrong.
    """
    if user is None or not getattr(user, "is_authenticated", True):
        return ""

    try:
        sections: list[str] = []
        try:
            identity = _fetch_identity(user)
            if identity:
                sections.append(identity)
        except Exception as exc:
            logger.warning("memory.context._fetch_identity failed: %s", type(exc).__name__)

        sections.extend(_cached_database_sections(user))

        if not sections:
            return ""

        # Profile first, then goals, mistakes, topics, activity, other notes.
        return "## LEARNER CONTEXT\n\n" + "\n\n".join(sections) + "\n"
    except Exception as exc:
        logger.error(
            "assemble_user_context failed for user=%s: %s",
            getattr(user, "id", None),
            type(exc).__name__,
        )
        return ""


# -------- Per-section helpers --------
# Each returns either a markdown chunk or ''. Exceptions propagate to
# the loop in _database_sections, which handles them uniformly. The
# database sections take `notes`, the learner's notes loaded once.


def _fetch_identity(user) -> str:
    parts: list[str] = []
    if getattr(user, "target_level", None):
        parts.append(f"{user.target_level} target")
    if getattr(user, "proficiency_level", None):
        parts.append(str(user.proficiency_level))
    if getattr(user, "mode", None):
        parts.append(f"mode={user.mode}")
    if getattr(user, "native_language", None):
        parts.append(f"native={user.native_language}")
    if getattr(user, "daily_goal_minutes", None):
        parts.append(f"{user.daily_goal_minutes} min/day goal")
    if not parts:
        return ""
    return "**Profile:** " + " . ".join(parts)


def _fetch_goal_notes(user, notes) -> str:
    contents = notes("goal")
    if not contents:
        return ""
    return "**Goals:**\n" + "\n".join(f"- {c}" for c in contents)


def _fetch_recent_mistakes(user, notes) -> str:
    """Top 3 mistake types from the last 7 days, grouped by type. For learners of English
    only: the French tutor is told the points themselves by the chat engine (#127)."""
    if user.target_language == "fr":
        return ""

    from collections import Counter

    from apps.progress.models import MistakeEntry
    from apps.progress.services import mistakes_in_language

    since = timezone.now() - timedelta(days=7)
    recents = (
        MistakeEntry.objects.filter(user=user, created_at__gte=since)
        .filter(mistakes_in_language(user.target_language))
        .values_list("mistake_type", flat=True)
    )
    counter = Counter(recents)
    top = counter.most_common(3)
    if not top:
        return ""
    formatted = ", ".join(f"{label} ({count}x)" for label, count in top)
    return f"**Recent mistakes (last 7 days):** {formatted}"


def _fetch_weakest_topics(user, notes) -> str:
    """Bottom 3 GrammarMastery rows by mastery_score, only topics the user has touched."""
    from apps.grammar.models import GrammarMastery

    rows = (
        GrammarMastery.objects.filter(
            user=user, attempts__gt=0, topic__language=user.target_language
        )
        .select_related("topic")
        .order_by("mastery_score")[:3]
    )
    if not rows:
        return ""
    parts = [f"{r.topic.title} ({int(r.mastery_score)}%)" for r in rows]
    return "**Weakest grammar topics:** " + ", ".join(parts)


def _fetch_recent_activity(user, notes) -> str:
    """One-line summary of activity in the last 7 days."""
    from apps.exam_prep.models import ExamSession
    from apps.progress.models import LessonCompletion
    from apps.progress.services import srs_reviews_since

    since = timezone.now() - timedelta(days=7)
    language = user.target_language

    lessons = LessonCompletion.objects.filter(
        user=user, lesson__language=language, completed_at__gte=since
    ).count()
    # An exam still being graded (or whose grading failed) has no score yet: not counted.
    mocks = (
        ExamSession.objects.filter(
            ExamSession.taken(), user=user, language=language, completed_at__gte=since, mode="mock"
        )
        .exclude(kind__in=ExamSession.EXAM_KINDS, score__isnull=True)
        .count()
    )
    # Reviews done this week, not cards whose next review falls after a week ago (#87).
    srs_reviews = srs_reviews_since(user, language, since)

    if lessons == 0 and mocks == 0 and srs_reviews == 0:
        return ""

    parts: list[str] = []
    if lessons:
        parts.append(f"{lessons} lesson{'s' if lessons != 1 else ''} completed")
    if mocks:
        parts.append(f"{mocks} mock exam{'s' if mocks != 1 else ''}")
    if srs_reviews:
        parts.append(f"{srs_reviews} SRS review{'s' if srs_reviews != 1 else ''}")

    return "**This week:** " + ", ".join(parts)


def _fetch_preference_weakness_background_notes(user, notes) -> str:
    """The newest active MemoryNote rows in preference/weakness/background, grouped."""
    headings = {
        "preference": "Preferences",
        "weakness": "Weaknesses (user-reported)",
        "background": "Background",
    }
    out_chunks: list[str] = []
    for cat, heading in headings.items():
        contents = notes(cat)
        if not contents:
            continue
        out_chunks.append(f"**{heading}:**\n" + "\n".join(f"- {c}" for c in contents))
    return "\n\n".join(out_chunks)
