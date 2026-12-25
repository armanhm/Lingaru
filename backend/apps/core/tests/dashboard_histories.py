"""Four learners for the dashboard's tests: none, three days, five months, a quiet year.

Made-up numbers on fixed dates, seen on Thursday 24 December 2026 at 10:00 in Paris.
"""

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from apps.core.models import Attempt
from apps.exam_prep.levels import attempt_weight
from apps.exam_prep.models import ExamExercise, ExamResponse, ExamSession
from tests.factories import UserFactory

PARIS = ZoneInfo("Europe/Paris")
NOW = datetime(2026, 12, 24, 10, 0, tzinfo=PARIS)
TODAY = NOW.date()


def learner(**kw):
    return UserFactory(target_language="fr", timezone="Europe/Paris", **kw)


def at(day, hour=9):
    return datetime.combine(day, time(hour), tzinfo=PARIS)


def ago(n):
    return TODAY - timedelta(days=n)


def answers(user, day, n=1, *, right=None, source="core_session", skill="structures", **kw):
    """`n` answers on a day, the first `right` of them right (all by default)."""
    right = n if right is None else right
    first = Attempt.objects.count()
    Attempt.objects.bulk_create(
        Attempt(
            user=user,
            source=source,
            source_ref=f"h:{first + i}",
            skill=skill,
            is_correct=i < right,
            **{"created_at": at(day), "score": 1.0 if i < right else 0.0, **kw},
        )
        for i in range(n)
    )


def marks(user, day, *scores, skill="writing"):
    """Whole marks of texts or recordings, out of 1."""
    for score in scores:
        source = {"writing": "core_write", "speaking": "core_speak"}[skill]
        answers(user, day, right=int(score >= 0.7), source=source, skill=skill, score=score)


# A score out of 100 that shows each level.
SCORES = {"A1": 35, "A2": 50, "B1": 65, "B2": 80, "C1": 90}


def exam(user, day, section="CE", level="B1", kind="exam_short", timed=True, **kw):
    """A finished exam-mode test that showed `level`."""
    fields = {"score": SCORES[level], "max_score": 100, "completed_at": at(day, 18), **kw}
    session = ExamSession.objects.create(
        user=user,
        section=section,
        kind=kind,
        mode="mock",
        cefr_level=level,
        weight=attempt_weight(kind, timed),
        timed=timed,
        **fields,
    )
    exercise = ExamExercise.objects.create(section=section, cefr_level=level, title="t")
    response = ExamResponse.objects.create(session=session, exercise=exercise, user_answer="a")
    ExamResponse.objects.filter(pk=response.pk).update(answered_at=at(day, 17))
    return session


def none():
    return learner(proficiency_level="A2")


def three_days():
    user = learner(proficiency_level="unsure")
    answers(user, ago(2), 6, right=4)
    answers(user, ago(1), 4, right=3, skill="reading")
    answers(user, ago(0), 8, right=5)
    marks(user, ago(0), 0.6)
    return user


def five_months():
    user = learner(proficiency_level="A2", tcf_target_nclc=7, tcf_exam_date=date(2027, 3, 14))
    first = date(2026, 7, 21)
    # Four days a week, a pause of two weeks in August, then a run of 14 days to 1 December
    # and one of 9 days to today.
    day = first
    while day <= ago(0):
        pause = date(2026, 8, 10) <= day <= date(2026, 8, 23) or day.isoformat() == "2026-11-17"
        run = date(2026, 11, 18) <= day <= date(2026, 12, 1) or day >= date(2026, 12, 16)
        between = date(2026, 12, 2) <= day <= date(2026, 12, 15)
        if run or (not pause and day.weekday() in ((0, 3) if between else (0, 1, 3, 4))):
            answers(user, day, 3 + day.day % 5, right=2 + day.day % 4)
        day += timedelta(days=1)
    for n in (2, 4, 6, 8):
        answers(user, ago(n), 10, right=6, source="dictation", skill="listening")
        answers(user, ago(n), 5, right=4, skill="reading")
        marks(user, ago(n), 0.55, 0.65)
    marks(user, ago(3), 0.5, 0.7, skill="speaking")
    # Reading confirms B1 on 2 November and shows B2 since; listening shows B1.
    exam(user, date(2026, 10, 20), "CE", "B1")
    exam(user, date(2026, 11, 2), "CE", "B1")
    exam(user, date(2026, 12, 17), "CE", "B2")
    exam(user, date(2026, 12, 21), "CE", "B2", timed=False)
    exam(user, date(2026, 11, 30), "CO", "B1")
    exam(user, date(2026, 12, 18), "CO", "B1", timed=False)
    exam(user, date(2026, 10, 9), "EE", "B1", kind="exam_full")
    return user


def quiet_year():
    user = learner(proficiency_level="B1", target_level="C1")
    for monday, days in (
        (date(2025, 12, 29), 4),
        (date(2026, 3, 9), 3),
        (date(2026, 8, 31), 5),
        (date(2026, 12, 21), 2),
    ):
        for n in range(days):
            answers(user, monday + timedelta(days=n), 5, right=3)
    return user


HISTORIES = {
    "none": none,
    "three_days": three_days,
    "five_months": five_months,
    "quiet_year": quiet_year,
}
