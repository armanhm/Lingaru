"""Which grammar point the coach begins with (Grammar Coach leads).

The order: missed lately, due for review, new, weakest. A topic is named once, for the first
reason that holds. Only French topics with enough questions for a round are chosen. When the
library has one, there is always a point.
"""

import random
from dataclasses import dataclass
from datetime import datetime, timedelta

from django.db.models import Count, prefetch_related_objects

from apps.core.learner.difficulty import effective_level
from apps.core.mistakes import mistakes_by_point
from apps.core.models import MapPoint
from apps.grammar.models import GrammarAnswer, GrammarDrillItem, GrammarMastery, GrammarTopic

LANGUAGE = "fr"
MIN_QUESTIONS = 5
MISSED_SINCE = timedelta(days=30)
# Right answers without help since the last mistake that end a weak point.
RIGHT_TO_LEAVE = 4
CHECK_QUESTIONS = 8
# How long a session, and a question left open anywhere, is one the learner goes on with.
CONTINUE_FOR = timedelta(hours=24)

LEVELS = ("A1", "A2", "B1", "B2", "C1", "C2")
# The library ends here: C1 and C2 begin with it too.
HIGHEST_START = "B2"
TOPIC_ORDER = ("category__order", "order", "cefr_level", "id")


@dataclass(frozen=True)
class Choice:
    topic: GrammarTopic
    why: str  # "missed", "due", "new" or "weakest"
    times: int = 0  # how often it was missed lately, for "missed"


def coach_topics():
    """The topics the coach can lead, in the library's order."""
    return (
        GrammarTopic.objects.filter(is_active=True, language=LANGUAGE)
        .annotate(questions=Count("drills"))
        .filter(questions__gte=MIN_QUESTIONS)
        .order_by(*TOPIC_ORDER)
    )


def _by_level(user, topics: list[GrammarTopic]) -> list[GrammarTopic]:
    """The learner's level first, then the nearest ones, the lower of two first."""
    start = min(LEVELS.index(effective_level(user)), LEVELS.index(HIGHEST_START))

    def distance(topic):
        steps = LEVELS.index(topic.cefr_level) - start
        return abs(steps), steps

    return sorted(topics, key=distance)


def _answered_topics(user) -> set[int]:
    """The topics with an answer anywhere in the app, a correction in the chat included. The
    grammar answers are read too: without a map point they leave no attempt."""
    on_the_map = MapPoint.objects.filter(kind="grammar", attempts__user=user)
    in_drills = GrammarAnswer.objects.filter(session__user=user)
    return set(on_the_map.values_list("grammar_topic_id", flat=True).distinct()) | set(
        in_drills.values_list("drill_item__topic_id", flat=True).distinct()
    )


def choices(user, now: datetime, limit: int | None = 4) -> list[Choice]:
    """The learner's points, the one to begin with first."""
    topics = {topic.pk: topic for topic in coach_topics()}
    if not topics:
        return []
    mastery = {
        row.topic_id: row
        for row in GrammarMastery.objects.filter(user=user, topic__in=topics, attempts__gt=0)
    }
    found: dict[int, Choice] = {}

    def add(topic_id, why, times=0):
        if topic_id in topics and topic_id not in found:
            found[topic_id] = Choice(topics[topic_id], why, times)

    for row in mistakes_by_point(user, now - MISSED_SINCE, limit=None, kinds=("grammar",)):
        if row["correct_since_last_mistake"] < RIGHT_TO_LEAVE:
            add(row["point"].grammar_topic_id, "missed", row["mistakes"])

    due = [m for m in mastery.values() if m.next_review_at and m.next_review_at <= now]
    for row in sorted(due, key=lambda m: (m.next_review_at, m.topic_id)):
        add(row.topic_id, "due")

    answered = _answered_topics(user) | mastery.keys()
    for topic in _by_level(user, [t for t in topics.values() if t.pk not in answered]):
        add(topic.pk, "new")

    # What is left was answered. One without a finished round has no score and comes last.
    scores = {topic_id: row.mastery_score for topic_id, row in mastery.items()}
    for topic_id in sorted(topics, key=lambda pk: scores.get(pk, float("inf"))):
        add(topic_id, "weakest")
    return list(found.values())[:limit]


def needs_check(user) -> bool:
    """Whether nothing is known yet: no French grammar answer anywhere in the app."""
    return not (
        MapPoint.objects.filter(kind="grammar", attempts__user=user).exists()
        or GrammarAnswer.objects.filter(session__user=user, drill_item__language=LANGUAGE).exists()
        or GrammarMastery.objects.filter(
            user=user, attempts__gt=0, topic__language=LANGUAGE
        ).exists()
    )


def check_questions(user) -> list[GrammarDrillItem]:
    """One question from each of eight topics near the learner's level, of as many
    categories as there are."""
    place: dict[int, int] = {}  # how many topics of its category and level come before it
    seen: dict[tuple, int] = {}
    topics = list(coach_topics())
    for topic in topics:
        key = (topic.cefr_level, topic.category_id)
        place[topic.pk] = seen[key] = seen.get(key, -1) + 1
    topics.sort(key=lambda topic: place[topic.pk])
    chosen = _by_level(user, topics)[:CHECK_QUESTIONS]
    prefetch_related_objects(chosen, "drills")
    # A topic can lose its questions between the two reads.
    return [random.choice(drills) for topic in chosen if (drills := list(topic.drills.all()))]
