"""The compass: the share of right answers in practice, per skill, over the last 30 days."""

from datetime import date, timedelta

from django.db.models import Avg, Count, Q

from ..activity import day_start
from ..models import Attempt

WINDOW_DAYS = 30
SKILLS = ("listening", "reading", "writing", "speaking", "structures")
# Exercises the app checks. Left out: exam tests (the path and the report have them),
# flashcards (the learner marks those), pronunciation (the same phrase again and again), and
# chat corrections and mini-games (they record only mistakes).
CHECKED_SOURCES = (
    "lesson_quiz",
    "conjugation",
    "grammar_drill",
    "dictation",
    "core_session",
    "core_review",
    "core_followup",
)
# The mark of a whole text or recording. Its corrections are attempts on "structures".
MARKED = {"writing": "core_write", "speaking": "core_speak"}
NEEDED = {"writing": 3, "speaking": 3}
NEEDED_ANSWERS = 10


def build_compass(found: dict[str, tuple[int, float | None]]) -> list[dict]:
    """`found` is skill -> (answers, value from 0 to 1). Every skill is listed; one with too
    few answers has no value."""
    out = []
    for skill in SKILLS:
        answers, value = found.get(skill, (0, None))
        needed = NEEDED.get(skill, NEEDED_ANSWERS)
        known = value is not None and answers >= needed
        out.append(
            {
                "skill": skill,
                "value": round(value, 2) if known else None,
                "answers": answers,
                "needed": needed,
            }
        )
    return out


def load_compass(user, today: date) -> list[dict]:
    """The compass on session day `today`. One query, counted in the database."""
    checked = Q(
        source__in=CHECKED_SOURCES,
        skill__in=[s for s in SKILLS if s not in MARKED],
        is_correct__isnull=False,
    )
    marked = Q()
    for skill, source in MARKED.items():
        marked |= Q(source=source, skill=skill, score__isnull=False)
    rows = (
        Attempt.objects.filter(
            checked | marked,
            user=user,
            helped=False,
            created_at__gte=day_start(user, today - timedelta(days=WINDOW_DAYS - 1)),
        )
        .order_by()
        .values_list("skill")
        .annotate(
            answers=Count("pk"), right=Count("pk", filter=Q(is_correct=True)), mark=Avg("score")
        )
    )
    return build_compass(
        {
            skill: (answers, mark if skill in MARKED else right / answers)
            for skill, answers, right, mark in rows
        }
    )
