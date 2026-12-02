"""Choosing what a nightly session is about: the learner's level, targets and article."""

import re
from datetime import timedelta

from django.db.models import Q

from apps.discover.models import DiscoverCard

from ..learner.ranking import rank_targets
from ..models import DailySession, MapPoint

LEVELS = ("A1", "A2", "B1", "B2", "C1", "C2")
ARTICLE_REUSE_DAYS = 14
ARTICLE_SCAN_LIMIT = 50  # newest eligible cards looked at per learner per night


def learner_level(user) -> str:
    """Self-reported level, else one level below the target, never below A1."""
    if user.proficiency_level in LEVELS:
        return user.proficiency_level
    target = user.target_level if user.target_level in LEVELS else "B2"
    return LEVELS[max(LEVELS.index(target) - 1, 0)]


def choose_target_groups(user, now) -> tuple[list[MapPoint], list[MapPoint]]:
    """(recurring points, new words), ranked by learner/ranking.py."""
    recurring, words = rank_targets(user, now, learner_level(user))
    return [t.point for t in recurring], [t.point for t in words]


def choose_targets(user, now) -> list[MapPoint]:
    """The mistake points followed by the new words."""
    mistakes, words = choose_target_groups(user, now)
    return mistakes + words


def _french_entries(card) -> list[str]:
    content = card.content_json or {}
    texts = [content.get("article_fr") or ""]
    for entry in content.get("key_vocabulary") or content.get("vocabulary") or []:
        if isinstance(entry, str):
            texts.append(entry)
        elif isinstance(entry, dict):
            texts.append(entry.get("fr") or entry.get("french") or entry.get("word") or "")
    return [t for t in texts if isinstance(t, str)]


def _mentions(card, labels) -> bool:
    texts = _french_entries(card)
    for label in labels:
        pattern = re.compile(rf"(?<!\w){re.escape(label)}(?!\w)", re.IGNORECASE)
        if any(pattern.search(t) for t in texts):
            return True
    return False


def choose_article(user, targets, now) -> DiscoverCard | None:
    """A fresh French news card, preferring one that mentions a target word; else the newest."""
    recent = DailySession.objects.filter(
        user=user,
        date__gte=now.date() - timedelta(days=ARTICLE_REUSE_DAYS),
        article__isnull=False,
    ).values_list("article_id", flat=True)
    cards = (
        DiscoverCard.objects.filter(type="news", language="fr")
        .filter(Q(expires_at__isnull=True) | Q(expires_at__gt=now))
        .exclude(pk__in=recent)
        .order_by("-generated_at", "-id")[:ARTICLE_SCAN_LIMIT]
    )
    labels = [t.label_fr for t in targets if t.kind == "word" and t.label_fr]
    newest = None
    for card in cards.iterator():
        if newest is None:
            newest = card
        if labels and _mentions(card, labels):
            return card
    return newest
