"""The compass: the share of right answers in practice, per skill, over the last 30 days."""

from datetime import date, timedelta

from django.db.models import Avg, Case, Count, F, Q, Value, When, Window
from django.db.models.functions import RowNumber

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


def _share(value: float) -> float:
    """Two decimals, but 1.0 only when every answer was right and 0.0 when none was."""
    if value in (0, 1):
        return float(value)
    return min(max(round(value, 2), 0.01), 0.99)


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
                "value": _share(value) if known else None,
                "answers": answers,
                "needed": needed,
            }
        )
    return out


def _counted(user, today: date):
    """The attempts of the last 30 session days that may count, repeats left out.

    The first answer to a question on a session day is the one that counts: after it the
    learner has seen the solution. A question is its prompt and its answer, for one wording
    ("Quel mot entends-tu ?") may serve many. Every marked text or recording counts.
    """
    first_day = today - timedelta(days=WINDOW_DAYS - 1)
    checked = Q(
        source__in=CHECKED_SOURCES,
        skill__in=[s for s in SKILLS if s not in MARKED],
        is_correct__isnull=False,
    )
    marked = Q()
    for skill, source in MARKED.items():
        marked |= Q(source=source, skill=skill, score__isnull=False)
    # The number of the session day, from its own bounds: right when the clocks change too.
    session_day = Case(
        *(
            When(created_at__lt=day_start(user, first_day + timedelta(days=n + 1)), then=Value(n))
            for n in range(WINDOW_DAYS - 1)
        ),
        default=Value(WINDOW_DAYS - 1),
    )
    # An attempt with no prompt cannot be told from another: each is its own question.
    unnamed = Case(When(prompt="", then=F("pk")), default=Value(0))
    numbered = Attempt.objects.filter(
        checked | marked, user=user, created_at__gte=day_start(user, first_day)
    ).annotate(
        nth=Window(
            RowNumber(),
            partition_by=[session_day, F("prompt"), F("expected_answer"), unnamed],
            order_by=["created_at", "pk"],
        )
    )
    return numbered.filter(Q(nth=1) | Q(source__in=MARKED.values()))


def load_compass(user, today: date) -> list[dict]:
    """The compass on session day `today`. One query, counted in the database."""
    # Help is looked at after the repeats: the answer after a helped one is a repeat too.
    rows = (
        Attempt.objects.filter(pk__in=_counted(user, today).order_by().values("pk"), helped=False)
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
