"""Choosing what a nightly session is about: the learner's level, targets and article."""

import random
import re
from collections import Counter
from datetime import timedelta

from django.db.models import Q

from apps.discover.magazine import MAGAZINE, REAL_NEWS, nearest_level
from apps.discover.models import DiscoverCard

from ..learner.interests import MIN_WEIGHT, interest_weights
from ..learner.ranking import rank_targets
from ..models import DailySession, MapPoint

LEVELS = ("A1", "A2", "B1", "B2", "C1", "C2")
ARTICLE_REUSE_DAYS = 14
MISC_WEIGHT = 0.5
TARGET_WORD_BONUS = 0.5
RECENT_TOPIC_PENALTY = 0.4
ARTICLE_SCAN_LIMIT = 50  # newest eligible cards looked at per learner per night


def learner_level(user) -> str:
    """Self-reported level, else one level below the target, never below A1."""
    if user.proficiency_level in LEVELS:
        return user.proficiency_level
    target = user.target_level if user.target_level in LEVELS else "B2"
    return LEVELS[max(LEVELS.index(target) - 1, 0)]


def choose_target_groups(user, now) -> tuple[list[MapPoint], list[MapPoint]]:
    """(recurring points, new words), ranked by learner/ranking.py."""
    from ..learner.difficulty import effective_level  # difficulty imports this module

    recurring, words = rank_targets(user, now, effective_level(user))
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


def _matched_word(card, labels) -> str | None:
    texts = _french_entries(card)
    for label in labels:
        pattern = re.compile(rf"(?<!\w){re.escape(label)}(?!\w)", re.IGNORECASE)
        if any(pattern.search(t) for t in texts):
            return label
    return None


def choose_article_and_word(
    user, targets, now, interests=None
) -> tuple[DiscoverCard | None, str | None]:
    """A fresh French news card by weighted chance, and the target word it mentions, if any.

    Without fresh news, the magazine articles nearest the learner's level are the cards.

    Weight per card: the topic's interest (0.5 for misc or blank) divided by the number of
    cards of that topic among those scanned, so a topic's chance follows the learner's
    interests and not how many stories the feed has; then +0.5 for a target word and
    -0.4 when the topic was in the learner's last 2 sessions. The floor is 0.05, or the
    card's interest share when that is smaller: a floor of 0.05 on each of 15 cards of a
    busy topic would give it more than its share and undo the division.
    Pass `interests` (from interest_weights) to avoid reading it twice.
    """
    recent = DailySession.objects.filter(
        user=user,
        date__gte=now.date() - timedelta(days=ARTICLE_REUSE_DAYS),
        article__isnull=False,
    ).values_list("article_id", flat=True)
    live = (
        DiscoverCard.objects.filter(type="news", language="fr")
        .filter(Q(expires_at__isnull=True) | Q(expires_at__gt=now))
        .exclude(pk__in=recent)
        .order_by("-generated_at", "-id")
    )
    cards = list(live.filter(REAL_NEWS)[:ARTICLE_SCAN_LIMIT])
    if not cards:
        from ..learner.difficulty import effective_level  # difficulty imports this module

        magazine = nearest_level(live.filter(MAGAZINE), effective_level(user))
        cards = list(magazine[:ARTICLE_SCAN_LIMIT])
    if not cards:
        return None, None
    if interests is None:
        interests = interest_weights(user)
    last_topics = set(
        DailySession.objects.filter(user=user, article__isnull=False)
        .order_by("-date")
        .values_list("article__topic", flat=True)[:2]
    )
    labels = [t.label_fr for t in targets if t.kind == "word" and t.label_fr]
    words = [_matched_word(card, labels) if labels else None for card in cards]
    per_topic = Counter(card.topic for card in cards)
    weights = []
    for card, word in zip(cards, words, strict=True):
        share = interests.get(card.topic, MISC_WEIGHT) / per_topic[card.topic]
        weight = share
        if word:
            weight += TARGET_WORD_BONUS
        if card.topic in last_topics:
            weight -= RECENT_TOPIC_PENALTY
        weights.append(max(weight, min(MIN_WEIGHT, share)))
    rng = random.Random(f"{user.pk}:{now.date()}")
    index = rng.choices(range(len(cards)), weights=weights)[0]
    return cards[index], words[index]


def choose_article(user, targets, now) -> DiscoverCard | None:
    return choose_article_and_word(user, targets, now)[0]
