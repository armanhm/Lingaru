"""The path of the first page: start, days, moments, goal and what the tests show now."""

from datetime import date, datetime, timedelta
from unittest.mock import patch

import pytest

from apps.core import activity
from apps.core.dashboard.path import load_path
from apps.core.home import build_home
from apps.core.report.build import build_report
from apps.exam_prep.models import ExamResponse, ExamSession
from apps.gamification.models import XPTransaction

from .dashboard_histories import (
    HISTORIES,
    NOW,
    PARIS,
    TODAY,
    ago,
    answers,
    at,
    exam,
    five_months,
    learner,
    quiet_year,
    three_days,
)

pytestmark = pytest.mark.django_db


def path_of(user, now=NOW, stored_best=0):
    today = activity.day_of(user, now)
    days = activity.day_counts(user, activity.BEGINNING, today)
    return load_path(user, now, today, days, stored_best)


def levels(path):
    return [(m["date"], m["skill"], m["level"]) for m in path["moments"] if m["kind"] == "level"]


def confirm(user, day, section="CE", level="B1", before=5):
    """Two timed short tests: the second, on `day`, confirms the level."""
    exam(user, day - timedelta(days=before), section, level)
    exam(user, day, section, level)


# ---------------------------------------------------------------- the four histories


def test_no_path_before_the_first_day():
    assert path_of(HISTORIES["none"]()) is None


def test_three_days():
    assert path_of(three_days()) == {
        "start": {"date": "2026-12-22", "level": None},
        "today": "2026-12-24",
        "goal": {
            "level": "B2",
            "source": "target_level",
            "nclc": None,
            "date": None,
            "date_passed": False,
            "reached": False,
        },
        "unit": "day",
        "active": ["2026-12-22", "2026-12-23", "2026-12-24"],
        "moments": [],
        "status": [],
    }


def test_five_months_with_exams():
    path = path_of(five_months())
    assert path["start"] == {"date": "2026-07-21", "level": "A2"}
    assert path["goal"] == {
        "level": "B2",
        "source": "tcf",
        "nclc": 7,
        "date": "2027-03-14",
        "date_passed": False,
        "reached": False,
    }
    assert path["unit"] == "week"
    assert path["active"][:4] == ["2026-07-20", "2026-07-27", "2026-08-03", "2026-08-24"]
    assert path["active"][-1] == "2026-12-21"
    # Reading has 3.0 of B2, shown and not confirmed; its B1 of November is history.
    assert path["moments"] == [
        {"kind": "level", "date": "2026-11-02", "skill": "reading", "level": "B1"},
        {"kind": "first_full_writing", "date": "2026-10-09"},
        {"kind": "best_run", "date": "2026-12-01", "days": 14},
    ]
    assert path["status"] == [
        {"skill": "listening", "level": "B1", "confirmed": False},
        {"skill": "reading", "level": "B2", "confirmed": False},
    ]


def test_a_quiet_year_is_not_a_line_of_progress():
    path = path_of(quiet_year())
    assert path["unit"] == "week"
    assert path["active"] == ["2025-12-29", "2026-03-09", "2026-08-31", "2026-12-21"]
    assert path["moments"] == []
    assert path["goal"]["level"] == "C1"


# ---------------------------------------------------------------- start, days


def test_by_day_for_two_months_then_by_week():
    user = learner()
    answers(user, ago(61))
    assert path_of(user)["unit"] == "day"
    answers(user, ago(62))
    path = path_of(user)
    assert path["unit"] == "week"
    assert path["active"] == ["2026-10-19"]


def test_half_past_midnight_belongs_to_the_day_before():
    user = learner()
    answers(user, TODAY, created_at=datetime(2026, 12, 24, 0, 30, tzinfo=PARIS))
    path = path_of(user, datetime(2026, 12, 24, 0, 45, tzinfo=PARIS))
    assert (path["today"], path["active"]) == ("2026-12-23", ["2026-12-23"])


@pytest.mark.parametrize("given", [None, "", "unsure"])
def test_an_unknown_start_level_is_null(given):
    user = learner(proficiency_level=given)
    answers(user, TODAY)
    assert path_of(user)["start"]["level"] is None


@pytest.mark.parametrize("source", ["flashcard", "pronunciation"])
def test_flashcards_or_pronunciation_alone_make_a_path(source):
    user = learner()
    answers(user, ago(1), source=source)
    assert path_of(user)["active"] == ["2026-12-23"]


def test_exams_alone_make_a_path():
    user = learner()
    confirm(user, ago(10))
    path = path_of(user)
    assert path["start"]["date"] == ago(15).isoformat()
    assert levels(path) == [(ago(10).isoformat(), "reading", "B1")]


# ---------------------------------------------------------------- goal


@pytest.mark.parametrize(
    ("exam_date", "passed"), [(date(2026, 12, 25), False), (TODAY, False), (ago(1), True)]
)
def test_an_exam_tomorrow_today_and_yesterday(exam_date, passed):
    user = learner(tcf_target_nclc=5, tcf_exam_date=exam_date)
    answers(user, TODAY)
    goal = path_of(user)["goal"]
    assert (goal["date"], goal["date_passed"]) == (exam_date.isoformat(), passed)


def test_the_goal_is_reached_only_with_all_four_skills_confirmed_now():
    user = learner(tcf_target_nclc=5)
    for section in ("CO", "CE", "EE"):
        confirm(user, ago(10), section, "B2")
    confirm(user, ago(61), "EO", "B2")
    assert path_of(user)["goal"]["reached"] is False
    confirm(user, ago(3), "EO", "B1")
    # B2 is above the B1 goal, and counts for it.
    assert path_of(user)["goal"]["reached"] is True


@pytest.mark.parametrize(("nclc", "band", "above"), [(6, "B1", "B2"), (8, "B2", "C1")])
def test_the_top_of_a_band_needs_the_next_band_confirmed(nclc, band, above):
    user = learner(tcf_target_nclc=nclc)
    for section in ("CO", "CE", "EE", "EO"):
        confirm(user, ago(20), section, band)
    goal = path_of(user)["goal"]
    assert (goal["level"], goal["nclc"], goal["reached"]) == (band, nclc, False)
    for section in ("CO", "CE", "EE"):
        confirm(user, ago(5), section, above)
    assert path_of(user)["goal"]["reached"] is False
    confirm(user, ago(5), "EO", above)
    assert path_of(user)["goal"]["reached"] is True


# ---------------------------------------------------------------- moments


def test_a_level_confirmed_90_days_ago_stays_in_the_path_and_not_in_the_status():
    user = learner()
    confirm(user, ago(90))
    path = path_of(user)
    assert levels(path) == [(ago(90).isoformat(), "reading", "B1")]
    assert path["status"] == []


def test_tests_more_than_60_days_apart_never_confirm_together():
    user = learner()
    exam(user, ago(100), "CE", "B1")
    exam(user, ago(39), "CE", "B1")
    assert levels(path_of(user)) == []
    exam(user, ago(20), "CE", "B1")
    assert levels(path_of(user)) == [(ago(20).isoformat(), "reading", "B1")]


def test_tests_exactly_60_days_apart_confirm_as_in_the_report():
    user = learner()
    exam(user, ago(80), "CE", "B1")
    exam(user, ago(20), "CE", "B1")
    assert levels(path_of(user)) == [(ago(20).isoformat(), "reading", "B1")]


def test_a_higher_level_shown_does_not_hide_the_one_confirmed():
    # Full timed B2 (3.0) after a timed B1 (2.0): the report shows "B2, to confirm".
    user = learner(tcf_target_nclc=7)
    exam(user, ago(20), "CE", "B1")
    exam(user, ago(10), "CE", "B2", kind="exam_full")
    path = path_of(user)
    assert path["status"] == [{"skill": "reading", "level": "B2", "confirmed": False}]
    assert levels(path) == [(ago(10).isoformat(), "reading", "B1")]


def test_only_the_highest_level_of_a_skill_is_a_moment():
    user = learner()
    confirm(user, ago(50), level="A2")
    confirm(user, ago(20), level="B2")
    assert levels(path_of(user)) == [(ago(20).isoformat(), "reading", "B2")]


def _closed_by_the_app(user, closed, ended, level="B1"):
    session = exam(
        user,
        closed,
        level=level,
        completed_at=at(closed),
        closed_by_learner=False,
        last_activity_at=at(ended),
    )
    ExamResponse.objects.filter(session=session).update(answered_at=at(ended))


def test_a_level_is_dated_by_the_latest_pass_it_needed():
    # The older test was closed last: the level was not proven before the newer one.
    user = learner()
    exam(user, ago(10))
    _closed_by_the_app(user, ago(5), ago(12))
    assert levels(path_of(user)) == [(ago(10).isoformat(), "reading", "B1")]


def test_a_pass_the_level_did_not_need_does_not_date_it():
    user = learner()
    exam(user, ago(20))
    exam(user, ago(6), timed=False)
    _closed_by_the_app(user, ago(5), ago(12))
    assert levels(path_of(user)) == [(ago(12).isoformat(), "reading", "B1")]


def test_two_skills_confirmed_the_same_day_and_at_most_four_moments():
    user = learner()
    for section, n in (("EO", 30), ("CE", 12), ("CO", 12), ("EE", 20)):
        confirm(user, ago(n), section)
    exam(user, ago(40), "EE", "A2", kind="exam_full")
    for n in range(8):
        answers(user, ago(n))
    moments = path_of(user)["moments"]
    assert [(m["kind"], m["skill"]) for m in moments] == [
        ("level", "listening"),
        ("level", "reading"),
        ("level", "writing"),
        ("level", "speaking"),
    ]


def test_the_first_full_writing_test_counts_whatever_its_mark():
    user = learner()
    exam(user, ago(30), "EE", "A1", kind="exam_full", score=10, max_score=100)
    exam(user, ago(20), "EE", "B1", kind="exam_full")
    ExamSession.objects.filter(score=10).update(cefr_level="")
    assert path_of(user)["moments"] == [{"kind": "first_full_writing", "date": ago(30).isoformat()}]


@pytest.mark.parametrize(("length", "shown"), [(6, False), (7, True)])
def test_a_run_is_a_moment_from_seven_days(length, shown):
    user = learner()
    for n in range(length):
        answers(user, ago(3 + n))
    expected = [{"kind": "best_run", "date": ago(3).isoformat(), "days": length}]
    assert path_of(user)["moments"] == (expected if shown else [])


@pytest.mark.parametrize("last", [0, 1])
def test_the_best_run_is_no_moment_while_it_goes_on(last):
    user = learner()
    for n in range(8):
        answers(user, ago(last + n))
    assert path_of(user)["moments"] == []
    # A shorter run that has ended is not the best one.
    for n in range(7):
        answers(user, ago(30 + n))
    assert path_of(user)["moments"] == []
    # One as long is.
    answers(user, ago(37))
    assert path_of(user)["moments"] == [
        {"kind": "best_run", "date": ago(30).isoformat(), "days": 8}
    ]


@pytest.mark.parametrize(("stored", "shown"), [(8, True), (9, False)])
def test_no_best_run_when_a_longer_one_is_stored(stored, shown):
    user = learner()
    for n in range(8):
        answers(user, ago(3 + n))
    moments = path_of(user, stored_best=stored)["moments"]
    assert [m["kind"] for m in moments] == (["best_run"] if shown else [])


def test_a_test_closed_later_by_the_app_is_dated_by_the_learner():
    user = learner()
    exam(user, ago(20))
    late = exam(
        user, ago(5), completed_at=at(ago(5)), closed_by_learner=False, last_activity_at=at(ago(12))
    )
    ExamResponse.objects.filter(session=late).update(answered_at=at(ago(12)))
    assert levels(path_of(user)) == [(ago(12).isoformat(), "reading", "B1")]


# ---------------------------------------------------------------- the report's words


def test_the_status_is_the_reports():
    user = five_months()
    sections = {s["skill"]: s["exam"] for s in build_report(user, NOW)["sections"]}
    for shown in path_of(user)["status"]:
        exam_part = sections.pop(shown["skill"])
        assert (exam_part["band"], exam_part["confirmed"]) == (shown["level"], shown["confirmed"])
    assert all(part["band"] is None or part["below"] for part in sections.values())


def test_a_level_not_reached_is_not_a_level_shown():
    user = learner(tcf_target_nclc=7)
    for n in range(6):
        # Practice at a picked level, failed: the report says "below B1".
        exam(user, ago(n + 1), "CE", "B1", kind="practice", score=30)
    band = build_report(user, NOW)["sections"][1]["exam"]
    assert (band["band"], band["below"]) == ("B1", True)
    assert path_of(user)["status"] == []


# ---------------------------------------------------------------- in the home payload


PARTS = {"path": "load_path", "compass": "load_compass", "days": "build_days"}


@pytest.mark.parametrize("part", PARTS)
def test_a_part_that_fails_is_named_hides_no_other_and_logs_no_text(part, caplog):
    user = three_days()
    with patch(f"apps.core.home.{PARTS[part]}", side_effect=ValueError("ma phrase")):
        home = build_home(user, NOW)
    assert home["failed"] == [part]
    assert home[part] is None
    assert all(home[other] for other in PARTS if other != part)
    assert "ValueError" in caplog.text and "ma phrase" not in caplog.text


def test_a_new_learner_is_not_a_failure():
    home = build_home(learner(), NOW)
    assert (home["path"], home["days"], home["failed"]) == (None, None, [])
    assert [d["active"] for d in home["rhythm"]["week_days"]] == [False] * 7


def test_an_unread_history_is_named_and_calls_no_day_inactive():
    user = three_days()
    XPTransaction.objects.create(user=user, activity_type="quiz_correct", xp_amount=5)
    with patch("apps.core.activity.day_counts", side_effect=RuntimeError):
        home = build_home(user)
    assert (home["path"], home["days"]) == (None, None)
    assert home["compass"] is not None
    assert home["failed"] == ["path", "days"]
    assert home["rhythm"]["week_days"] == []
    assert home["rhythm"]["week_xp"] == 5
