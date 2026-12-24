from datetime import datetime, timedelta
from datetime import timezone as dt_tz

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.core.attempts import new_ref, record_attempt
from apps.core.models import LearnerPointState, MapPoint
from apps.core.report.build import build_report
from apps.exam_prep.models import ExamSession
from tests.factories import UserFactory

User = get_user_model()
URL = "/api/core/report/"
NOW = datetime(2026, 12, 2, 12, 0, tzinfo=dt_tz.utc)


@pytest.fixture
def user(db):
    return UserFactory(tcf_target_nclc=7)


def _session(user, section="CO", level="B2", ratio=0.8, days=5, score=True, max_score=10):
    return ExamSession.objects.create(
        user=user,
        section=section,
        cefr_level=level,
        completed_at=NOW - timedelta(days=days),
        score=ratio * max_score if score else None,
        max_score=max_score,
    )


def _point(kind="word", slug="a", level="A1"):
    return MapPoint.objects.create(
        kind=kind, key=f"{kind}:{slug}", label_fr=f"fr {slug}", label_en="", cefr_level=level
    )


def _att(user, points, ok=True, source="lesson_quiz", skill="listening", helped=False, i=0):
    return record_attempt(
        user,
        source=source,
        source_ref=new_ref("t"),
        skill=skill,
        is_correct=ok,
        points=points,
        created_at=NOW - timedelta(days=1, minutes=i),
        helped=helped,
        spot=False,
    )


def _section(data, skill):
    return next(s for s in data["sections"] if s["skill"] == skill)


def test_report_with_no_data(user):
    data = build_report(user, NOW)
    assert data["target"] == {"nclc": 7, "band": "B2", "upper_of_band": False, "next_band": "C1"}
    assert data["exam_date"] is None and data["weeks_left"] is None
    assert [s["skill"] for s in data["sections"]] == ["listening", "reading", "writing", "speaking"]
    assert all(s["status"] == "not_enough" for s in data["sections"])
    assert _section(data, "listening")["daily"] == {"band": None, "answers": 0, "practised": True}
    assert _section(data, "writing")["daily"] == {"band": None, "answers": 0, "practised": False}
    assert data["overall"] == {
        "status": "not_enough",
        "sections": ["listening", "reading", "writing", "speaking"],
    }
    assert data["came_back"]["enough"] is False
    assert data["points"] == {"strongest": [], "weakest": [], "enough": False}


def test_exam_sessions_feed_the_band(user):
    for d in (1, 2, 3, 4, 5, 6, 10, 59):
        _session(user, ratio=0.8, days=d)
    for _ in range(8):
        _session(user, level="C1", ratio=0.9, days=61)
    sec = _section(build_report(user, NOW), "listening")
    assert sec["exam"] == {
        "band": "B2",
        "below": False,
        "confirmed": True,
        "tests": 8,
        "full": 0,
    }
    assert sec["status"] == "at_target"


def _exam(user, level, ratio, *, kind="exam_short", weight=2, section="CO"):
    from apps.exam_prep.models import ExamExercise, ExamResponse

    session = _session(user, section=section, level=level, ratio=ratio)
    ExamSession.objects.filter(pk=session.pk).update(kind=kind, weight=weight)
    exercise = ExamExercise.objects.create(section=section, cefr_level="B2", title="t")
    ExamResponse.objects.create(session=session, exercise=exercise, user_answer="a")


def test_an_exam_is_a_pass_at_the_level_its_score_shows(user):
    """55 % is A2 on an exam nobody picked a level for: it confirms A2, 70 % or not."""
    for _ in range(2):
        _exam(user, "A2", 0.55)
    sec = _section(build_report(user, NOW), "listening")
    assert (sec["exam"]["band"], sec["exam"]["confirmed"]) == ("A2", True)
    assert sec["status"] == "below_target"


def test_practice_passes_at_70_percent_of_the_level_picked(user):
    for _ in range(4):
        _session(user, ratio=0.7)
    for _ in range(4):
        _session(user, ratio=0.69)
    exam = _section(build_report(user, NOW), "listening")["exam"]
    assert (exam["band"], exam["tests"]) == (None, 8)
    for _ in range(4):
        _session(user, ratio=0.7)
    exam = _section(build_report(user, NOW), "listening")["exam"]
    assert (exam["band"], exam["confirmed"]) == ("B2", True)


def test_one_full_test_is_shown_to_confirm(user):
    _exam(user, "B2", 0.8, kind="exam_full", weight=3, section="EE")
    sec = _section(build_report(user, NOW), "writing")
    assert sec["exam"] == {
        "band": "B2",
        "below": False,
        "confirmed": False,
        "tests": 1,
        "full": 1,
    }
    assert sec["status"] == "not_enough"


@pytest.mark.parametrize("full", [True, False])
def test_a_task_held_at_its_ceiling_does_not_put_the_learner_behind(user, full):
    """Task 1 at 20/20 shows B1 at most: with B2 as the target, that is no sign of less."""
    if full:
        _exam(user, "B2", 0.8, kind="exam_full", weight=3, section="EE")
    else:
        _exam(user, "B1", 1.0, section="EE")
    _exam(user, "B1", 1.0, section="EE")
    data = build_report(user, NOW)
    writing = _section(data, "writing")
    shown = (writing["exam"]["band"], writing["exam"]["confirmed"])
    assert shown == (("B2", False) if full else ("B1", True))
    assert writing["status"] == "not_enough"
    assert data["overall"] == {
        "status": "not_enough",
        "sections": ["listening", "reading", "writing", "speaking"],
    }


def test_tasks_marked_at_their_own_level_do_put_the_learner_behind(user):
    for _ in range(2):
        _exam(user, "B1", 0.7, section="EE")
    data = build_report(user, NOW)
    assert _section(data, "writing")["status"] == "below_target"
    assert data["overall"] == {"status": "behind", "sections": ["writing"]}


def test_practice_is_never_held(user):
    """Practice picked at B1 and scored 100 % is at the level picked, not under a ceiling."""
    for _ in range(8):
        _session(user, section="EE", level="B1", ratio=1.0)
    data = build_report(user, NOW)
    assert _section(data, "writing")["status"] == "below_target"
    assert data["overall"] == {"status": "behind", "sections": ["writing"]}


def test_an_exam_with_no_level_stays_out(user):
    """Under 30 % an exam shows no level: it is not counted at all."""
    for _ in range(3):
        _exam(user, "", 0.2)
    exam = _section(build_report(user, NOW), "listening")["exam"]
    assert (exam["band"], exam["below"], exam["tests"]) == (None, False, 0)


def test_ungraded_and_zero_max_sessions_are_skipped(user):
    _session(user, score=False)
    _session(user, max_score=0)
    ExamSession.objects.create(user=user, section="CO", cefr_level="B2", max_score=10, score=9)
    sec = _section(build_report(user, NOW), "listening")
    assert sec["exam"]["tests"] == 0


def test_daily_excludes_exam_and_helped(user):
    p = _point(level="B1")
    for i in range(15):
        _att(user, [p], i=i)
    _att(user, [p], source="exam", i=20)
    _att(user, [p], helped=True, i=21)
    daily = _section(build_report(user, NOW), "listening")["daily"]
    assert daily == {"band": "B1", "answers": 15, "practised": True}
    assert _section(build_report(user, NOW), "reading")["daily"]["answers"] == 0


def test_daily_level_ignores_themes(user):
    theme = _point("theme", "t", "B2")
    word = _point("word", "w", "A2")
    for i in range(15):
        _att(user, [theme, word], i=i)
    daily = _section(build_report(user, NOW), "listening")["daily"]
    assert daily["band"] == "A2"


def test_points_strongest_weakest(user):
    pts = [_point("word", f"p{i}") for i in range(6)]
    theme = _point("theme", "th")
    for i, p in enumerate(pts):
        LearnerPointState.objects.create(user=user, point=p, attempts=5, strength=i / 10)
    LearnerPointState.objects.create(user=user, point=theme, attempts=9, strength=1.0)
    data = build_report(user, NOW)["points"]
    assert data["enough"] is True
    assert [p["key"] for p in data["strongest"]] == ["word:p5", "word:p4", "word:p3"]
    assert [p["key"] for p in data["weakest"]] == ["word:p0", "word:p1", "word:p2"]
    assert data["strongest"][0]["label"] == "fr p5"


def test_no_target_404_code(user):
    user.tcf_target_nclc = None
    user.save()
    c = APIClient()
    c.force_authenticate(user)
    r = c.get(URL)
    assert r.status_code == 404
    assert r.json() == {
        "detail": "Set a TCF target in Settings to see your report.",
        "code": "no_target",
    }


def test_english_learner_404(user):
    user.target_language = "en"
    user.save()
    c = APIClient()
    c.force_authenticate(user)
    r = c.get(URL)
    assert r.status_code == 404
    assert "code" not in r.json()


def test_report_api_ok(user):
    c = APIClient()
    c.force_authenticate(user)
    r = c.get(URL)
    assert r.status_code == 200 and r.json()["target"]["nclc"] == 7


def test_query_count(user, django_assert_max_num_queries):
    p = _point(level="B1")
    for i in range(20):
        _att(user, [p], i=i)
    for d in (1, 2, 3):
        _session(user, days=d)
    LearnerPointState.objects.filter(user=user, point=p).update(attempts=6, strength=0.4)
    with django_assert_max_num_queries(12):
        build_report(user, NOW)


@pytest.mark.parametrize(
    ("n", "strong", "weak"),
    [
        (2, ["word:p1"], ["word:p0"]),
        (3, ["word:p2", "word:p1"], ["word:p0"]),
        (5, ["word:p4", "word:p3", "word:p2"], ["word:p0", "word:p1"]),
        (
            7,
            ["word:p6", "word:p5", "word:p4"],
            ["word:p0", "word:p1", "word:p2"],
        ),
    ],
)
def test_points_split_by_count(user, n, strong, weak):
    for i in range(n):
        p = _point("word", f"p{i}")
        LearnerPointState.objects.create(user=user, point=p, attempts=5, strength=i / 10)
    data = build_report(user, NOW)["points"]
    assert [p["key"] for p in data["strongest"]] == strong
    assert [p["key"] for p in data["weakest"]] == weak
    assert data["enough"] is True


def test_points_ties_ascending_by_key(user):
    for slug in ("c", "a", "b", "d"):
        LearnerPointState.objects.create(
            user=user, point=_point("word", slug), attempts=5, strength=0.5
        )
    data = build_report(user, NOW)["points"]
    assert [p["key"] for p in data["strongest"]] == ["word:a", "word:b"]
    assert [p["key"] for p in data["weakest"]] == ["word:c", "word:d"]


def test_other_learner_data_does_not_leak(user):
    c = APIClient()
    c.force_authenticate(user)
    before_data = build_report(user, NOW)
    before_api = c.get(URL).json()

    other = User.objects.create_user(
        username="other",
        email="other@example.com",
        password="pw12345!x",
        target_language="fr",
        timezone="Europe/Paris",
        tcf_target_nclc=9,
    )
    for d in (1, 2, 3):
        _session(other, ratio=0.9, days=d)
    pts = [_point("word", f"o{i}", "B1") for i in range(8)]
    for i, p in enumerate(pts):
        LearnerPointState.objects.create(user=other, point=p, attempts=9, strength=i / 10)
    for i in range(30):
        _att(other, [pts[0]], ok=i % 2 == 0, i=i + 100)
    for i in range(12):
        _att(other, [pts[1]], ok=i >= 3, i=i + 200)

    assert build_report(user, NOW) == before_data
    after = build_report(user, NOW)
    assert all(s["exam"]["tests"] == 0 for s in after["sections"])
    assert after["points"] == {"strongest": [], "weakest": [], "enough": False}
    assert all(w["answers"] == 0 for w in after["came_back"]["weeks"])
    assert c.get(URL).json() == before_api


def test_a_finished_exam_counts_and_an_empty_closed_exam_does_not(user):
    from apps.exam_prep.models import ExamExercise, ExamResponse

    ex = ExamExercise.objects.create(section="CO", cefr_level="B2", title="t", language="fr")
    finished = _session(user, level="B2", ratio=0.8)
    ExamSession.objects.filter(pk=finished.pk).update(kind="exam_short")
    ExamResponse.objects.create(session=finished, exercise=ex, user_answer="a", is_correct=True)
    # Closed with no answer (abandoned, or closed by the cleanup).
    empty = _session(user, level="B2", ratio=0.0)
    ExamSession.objects.filter(pk=empty.pk).update(kind="exam_short")
    # A practice or mock session with no stored answer counts as before.
    _session(user, level="B2", ratio=0.9)
    sec = _section(build_report(user, NOW), "listening")
    assert sec["exam"]["tests"] == 2
