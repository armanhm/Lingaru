"""Assemble the TCF report from exam sessions, daily answers and point states."""

from datetime import datetime, timedelta
from typing import NamedTuple

from apps.core.models import Attempt, LearnerPointState
from apps.core.sessions.builder import local_now
from apps.exam_prep.levels import higher_level
from apps.exam_prep.models import ExamSession
from apps.exam_prep.scoring import score_to_cefr

from .bands import (
    EXAM_SECTION,
    LEVELS,
    PASS_RATIO,
    SECTIONS,
    ExamTest,
    daily_band,
    exam_band,
    level_band,
    next_band,
    overall,
    section_status,
    target_band,
    upper_of_band,
    weeks_left,
)
from .came_back import came_back_weeks

WINDOW_DAYS = 60
DAILY_SKILLS = ("listening", "reading")
MIN_POINT_ATTEMPTS = 5
PICK = 3
_LEVEL_KINDS = ("word", "grammar", "trap")
# Sources whose answers never count in the skill bands: exams have their own, and a chat
# correction or a mini-game mistake is a mistake seen, never a graded answer (both record only
# wrong ones).
NOT_IN_BANDS = ("exam", "core_chat", "mini_game")


_SECTION_SKILL = {code: skill for skill, code in EXAM_SECTION.items()}


class TakenTest(NamedTuple):
    """A counted test with its dates. `ended_at` is when the learner was last at it: the
    deadline, or their last answer, when the app closed the test after that."""

    skill: str
    completed_at: datetime
    ended_at: datetime
    test: ExamTest


def _ended_at(completed_at, deadline_at, last_activity_at, by_learner) -> datetime:
    ends = [completed_at, deadline_at, None if by_learner else last_activity_at]
    return min(end for end in ends if end is not None)


def first_full_writing(user) -> datetime | None:
    """When the learner's first full writing test ended, whatever its mark (the report leaves
    out one under A1). One query."""
    row = (
        ExamSession.objects.filter(
            ExamSession.taken(),
            user=user,
            language=user.target_language,
            section=EXAM_SECTION["writing"],
            kind="exam_full",
            completed_at__isnull=False,
        )
        .order_by("completed_at", "pk")
        .values_list("completed_at", "deadline_at", "last_activity_at", "closed_by_learner")
        .first()
    )
    return None if row is None else _ended_at(*row)


def taken_tests(user, since: datetime | None = None) -> list[TakenTest]:
    """The tests the report counts, oldest first, from `since` or of all time. One query."""
    rows = ExamSession.objects.filter(
        ExamSession.taken(),
        user=user,
        language=user.target_language,
        completed_at__isnull=False,
        score__isnull=False,
        max_score__gt=0,
        cefr_level__in=LEVELS,
    ).order_by("completed_at", "pk")
    if since is not None:
        rows = rows.filter(completed_at__gte=since)
    out = []
    for (
        code,
        kind,
        level,
        score,
        max_score,
        weight,
        completed_at,
        deadline_at,
        last_activity_at,
        by_learner,
    ) in rows.values_list(
        "section",
        "kind",
        "cefr_level",
        "score",
        "max_score",
        "weight",
        "completed_at",
        "deadline_at",
        "last_activity_at",
        "closed_by_learner",
    ):
        # Practice is passed or not at the level the learner picked. An exam has no
        # picked level: its level is what the score showed, so it is passed there.
        exam = kind in ExamSession.EXAM_KINDS
        by_score = score_to_cefr(score / max_score * 100)
        test = ExamTest(
            level,
            passed=exam or score / max_score >= PASS_RATIO,
            weight=weight,
            full=kind == "exam_full",
            exam=exam,
            # The level stored is under what the score gives: a ceiling held it.
            held=exam and higher_level(level, by_score) != level,
        )
        ended_at = _ended_at(completed_at, deadline_at, last_activity_at, by_learner)
        out.append(TakenTest(_SECTION_SKILL[code], completed_at, ended_at, test))
    return out


def _exam_tests(user, since) -> dict[str, list[ExamTest]]:
    tests: dict[str, list[ExamTest]] = {skill: [] for skill in SECTIONS}
    for taken in taken_tests(user, since):
        tests[taken.skill].append(taken.test)
    return tests


def _daily_answers(user, since) -> dict[str, list[tuple[str, bool]]]:
    attempts = (
        Attempt.objects.filter(
            user=user,
            created_at__gte=since,
            helped=False,
            is_correct__isnull=False,
            skill__in=DAILY_SKILLS,
        )
        .exclude(source__in=NOT_IN_BANDS)
        .prefetch_related("points")
    )
    out: dict[str, list[tuple[str, bool]]] = {skill: [] for skill in DAILY_SKILLS}
    for attempt in attempts:
        levels = [
            p.cefr_level for p in attempt.points.all() if p.kind in _LEVEL_KINDS and p.cefr_level
        ]
        if levels:
            out[attempt.skill].append((max(levels, key=LEVELS.index), attempt.is_correct))
    return out


_PRACTICE_SOURCE_SKILL = {"core_write": "writing", "core_speak": "speaking"}


def _practice_levels(user, since) -> dict[str, list[str]]:
    rows = Attempt.objects.filter(
        user=user,
        created_at__gte=since,
        source__in=_PRACTICE_SOURCE_SKILL,
        skill__in=_PRACTICE_SOURCE_SKILL.values(),
        level__in=LEVELS,
    ).values_list("skill", "level")
    out: dict[str, list[str]] = {skill: [] for skill in _PRACTICE_SOURCE_SKILL.values()}
    for skill, level in rows:
        out[skill].append(level)
    return out


def _points(user) -> dict:
    states = list(
        LearnerPointState.objects.filter(
            user=user, attempts__gte=MIN_POINT_ATTEMPTS, point__kind__in=_LEVEL_KINDS
        )
        .select_related("point")
        .order_by("-strength", "point__key")
    )
    if len(states) < 2:
        return {"strongest": [], "weakest": [], "enough": False}
    if len(states) >= 2 * PICK:
        count = PICK
    else:
        count = (len(states) + 1) // 2
    strongest = states[:count]
    rest = sorted(states[count:], key=lambda s: (s.strength, s.point.key))
    weakest = rest[:PICK]

    def item(state):
        return {"key": state.point.key, "label": state.point.label_fr}

    return {
        "strongest": [item(s) for s in strongest],
        "weakest": [item(s) for s in weakest],
        "enough": True,
    }


def build_report(user, now: datetime | None = None) -> dict:
    local = local_now(user, now)
    since = local - timedelta(days=WINDOW_DAYS)
    nclc = user.tcf_target_nclc
    band = target_band(nclc)
    exams = _exam_tests(user, since)
    daily = _daily_answers(user, since)
    practice = _practice_levels(user, since)

    sections = []
    statuses = {}
    for skill in SECTIONS:
        exam = exam_band(exams[skill])
        status = section_status(exam, exams[skill], band)
        statuses[skill] = status
        if skill in DAILY_SKILLS:
            day = {**daily_band(daily[skill]), "practised": True}
        else:
            found = level_band(practice[skill])
            day = {**found, "practised": found["answers"] > 0}
        sections.append({"skill": skill, "exam": exam, "daily": day, "status": status})

    exam_date = user.tcf_exam_date
    return {
        "target": {
            "nclc": nclc,
            "band": band,
            "upper_of_band": upper_of_band(nclc),
            "next_band": next_band(band),
        },
        "exam_date": exam_date.isoformat() if exam_date else None,
        "weeks_left": weeks_left(exam_date, local.date()),
        "overall": overall(statuses),
        "sections": sections,
        "came_back": came_back_weeks(user, now),
        "points": _points(user),
    }
