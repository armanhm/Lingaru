"""One meaning of a day of practice: the days, the runs, and what marks a day."""

from datetime import date, datetime, timedelta
from datetime import timezone as dt_tz
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core import activity
from apps.core.attempts import record_attempt
from apps.core.models import Attempt, DailySession, FollowUp, PracticeAnswer, ReviewSession
from apps.core.practice.recording import record_mark
from apps.core.sessions.builder import local_now, session_date
from apps.exam_prep.models import ExamExercise, ExamResponse, ExamSession
from apps.gamification.models import UserStats, XPTransaction
from tests.factories import UserFactory

NOW = "django.utils.timezone.now"
PARIS = ZoneInfo("Europe/Paris")
DAY = date(2026, 11, 12)

ITEM = {
    "id": "q1",
    "kind": "mcq",
    "prompt": "Choisissez",
    "options": ["a", "b"],
    "correct": "b",
    "explanation": "",
    "points": [],
    "skill": "structures",
}


@pytest.fixture(autouse=True)
def _clean_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def user(db):
    return UserFactory(target_language="fr", timezone="Europe/Paris")


def _client(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _attempt(user, moment, source="lesson_quiz", ref=None):
    return Attempt.objects.create(
        user=user,
        source=source,
        source_ref=ref or f"t:{Attempt.objects.count()}",
        skill="structures",
        is_correct=True,
        created_at=moment,
    )


def _xp(user, moment, activity_type="quiz_correct"):
    txn = XPTransaction.objects.create(user=user, activity_type=activity_type, xp_amount=5)
    XPTransaction.objects.filter(pk=txn.pk).update(created_at=moment)


def _daily(user, day=DAY, **kw):
    kw.setdefault("items", [ITEM])
    kw.setdefault("practice", [{"id": "w1", "kind": "write", "prompt": "?", "skill": "writing"}])
    return DailySession.objects.create(user=user, date=day, status="full", **kw)


def _days(user, since=DAY - timedelta(days=30), until=DAY + timedelta(days=30)):
    return activity.day_counts(user, since, until)


def _streak(user):
    stats = UserStats.objects.filter(user=user).first()
    return None if stats is None else (stats.current_streak, stats.last_active_date)


# ---------------------------------------------------------------- runs


def _span(first, n):
    return [first + timedelta(days=i) for i in range(n)]


def test_runs_on_no_days():
    assert activity.runs([], DAY) == (0, 0, None)


@pytest.mark.parametrize(("ago", "current"), [(0, 1), (1, 1), (2, 0)])
def test_runs_on_one_day(ago, current):
    day = DAY - timedelta(days=ago)
    assert activity.runs([day], DAY) == (current, 1, day)


def test_runs_on_many_days_in_any_order_and_repeated():
    days = _span(DAY - timedelta(days=4), 5)
    assert activity.runs([*reversed(days), DAY], DAY) == (5, 5, DAY)


def test_a_gap_ends_a_run():
    days = [*_span(DAY - timedelta(days=20), 6), *_span(DAY - timedelta(days=1), 2)]
    assert activity.runs(days, DAY) == (2, 6, DAY - timedelta(days=15))


def test_the_latest_of_equal_best_runs_is_kept():
    days = [*_span(DAY - timedelta(days=20), 3), *_span(DAY - timedelta(days=10), 3)]
    assert activity.runs(days, DAY) == (0, 3, DAY - timedelta(days=8))


def test_runs_ignore_days_after_today():
    assert activity.runs([DAY, DAY + timedelta(days=1)], DAY) == (1, 1, DAY)


# ---------------------------------------------------------------- day_counts


def test_half_past_midnight_belongs_to_the_day_before(user):
    _attempt(user, datetime(2026, 11, 12, 23, 30, tzinfo=PARIS))
    _attempt(user, datetime(2026, 11, 13, 0, 30, tzinfo=PARIS))
    _attempt(user, datetime(2026, 11, 13, 2, 59, tzinfo=PARIS))
    _attempt(user, datetime(2026, 11, 13, 3, 0, tzinfo=PARIS))
    assert _days(user) == {DAY: 3, DAY + timedelta(days=1): 1}


@pytest.mark.parametrize("zone", ["Pacific/Auckland", "Pacific/Pago_Pago", "Asia/Kolkata"])
def test_days_far_from_utc(db, zone):
    user = UserFactory(timezone=zone)
    local = ZoneInfo(zone)
    _attempt(user, datetime(2026, 11, 13, 0, 30, tzinfo=local))
    _xp(user, datetime(2026, 11, 13, 23, 30, tzinfo=local))
    assert _days(user) == {DAY: 1, DAY + timedelta(days=1): 1}


@pytest.mark.parametrize("day", [date(2026, 3, 29), date(2026, 10, 25)])
def test_the_day_agrees_with_session_date_when_the_clocks_change(user, day):
    start = datetime(day.year, day.month, day.day, tzinfo=PARIS).astimezone(dt_tz.utc)
    expected = {}
    for half_hours in range(16):
        moment = start + timedelta(minutes=30 * half_hours)
        _attempt(user, moment)
        key = session_date(user, local_now(user, moment))
        expected[key] = expected.get(key, 0) + 1
    assert activity.day_counts(user, day - timedelta(days=3), day + timedelta(days=3)) == expected


def test_the_window_holds_whole_session_days(user):
    for day in (11, 12, 13, 14):
        _attempt(user, datetime(2026, 11, day, 1, 0, tzinfo=PARIS))
    got = activity.day_counts(user, date(2026, 11, 11), date(2026, 11, 12))
    assert got == {date(2026, 11, 11): 1, date(2026, 11, 12): 1}


def test_an_answer_with_an_attempt_and_xp_counts_once(user):
    noon = datetime(2026, 11, 12, 12, 0, tzinfo=PARIS)
    _attempt(user, noon)
    _xp(user, noon)
    assert _days(user) == {DAY: 1}


def test_a_skipped_writing_item_does_not_count_and_a_sent_one_does(user):
    session = _daily(user)
    noon = datetime(2026, 11, 12, 12, 0, tzinfo=PARIS)
    PracticeAnswer.objects.create(
        user=user, session=session, item_id="w1", kind="write", status="skipped", created_at=noon
    )
    assert _days(user) == {}
    PracticeAnswer.objects.create(
        user=user, session=session, item_id="s1", kind="speak", given="Oui", created_at=noon
    )
    assert _days(user) == {DAY: 1}


def test_a_late_mark_does_not_make_the_day_it_was_marked_on_active(user):
    answer = PracticeAnswer.objects.create(
        user=user,
        session=_daily(user),
        item_id="w1",
        kind="write",
        given="Un texte.",
        created_at=datetime(2026, 11, 12, 21, 0, tzinfo=PARIS),
    )
    with patch(NOW, return_value=datetime(2026, 11, 13, 4, 0, tzinfo=PARIS)):
        record_mark(answer, {"score": 15, "corrections": []})
    assert Attempt.objects.filter(user=user, source="core_write").count() == 1
    assert _days(user) == {DAY: 1}


def _exam_answer(user, moment, text="a", **session):
    exercise = ExamExercise.objects.create(
        section="EE", cefr_level="B1", title="t", content={}, language="fr"
    )
    exam = ExamSession.objects.create(
        user=user, section="EE", cefr_level="B1", mode="mock", language="fr", **session
    )
    response = ExamResponse.objects.create(session=exam, exercise=exercise, user_answer=text)
    ExamResponse.objects.filter(pk=response.pk).update(answered_at=moment)
    return exam


def test_an_exam_counts_on_the_day_it_was_answered_not_closed_or_graded(user):
    # Abandoned on the 12th, closed and graded by the cleanup on the 20th.
    _exam_answer(user, datetime(2026, 11, 12, 18, 0, tzinfo=PARIS), closed_by_learner=False)
    _exam_answer(user, datetime(2026, 11, 20, 4, 0, tzinfo=PARIS), text="")
    _xp(user, datetime(2026, 11, 20, 4, 0, tzinfo=PARIS), activity_type="exam_EE_mock")
    _attempt(user, datetime(2026, 11, 20, 4, 0, tzinfo=PARIS), source="exam")
    assert _days(user) == {DAY: 1}


def test_another_learners_days_are_not_counted(user):
    _attempt(UserFactory(), datetime(2026, 11, 12, 12, 0, tzinfo=PARIS))
    assert _days(user) == {}


def test_a_long_history_costs_no_more_queries(user, django_assert_num_queries):
    with django_assert_num_queries(4):
        activity.day_counts(user, activity.BEGINNING, DAY)
    for i in range(40):
        _attempt(user, datetime(2026, 11, 12, 12, 0, tzinfo=PARIS) - timedelta(days=i))
        _xp(user, datetime(2026, 11, 12, 12, 0, tzinfo=PARIS) - timedelta(days=i))
    with django_assert_num_queries(4):
        assert len(activity.day_counts(user, activity.BEGINNING, DAY)) == 40


# ---------------------------------------------------------------- what marks a day


def _answer_daily(user, session, answer="b"):
    return _client(user).post(
        "/api/core/today/answer/",
        {"session_id": session.id, "item_id": "q1", "answer": answer},
        format="json",
    )


def test_a_learner_who_only_does_the_daily_session_has_days_in_a_row(user):
    for i in range(3):
        moment = datetime(2026, 11, 12 + i, 8, 0, tzinfo=PARIS)
        with patch(NOW, return_value=moment):
            session = _daily(user, DAY + timedelta(days=i))
            assert _answer_daily(user, session).status_code == 200
            assert _streak(user) == (i + 1, DAY + timedelta(days=i))
        # The model's default date does not follow the patched clock.
        Attempt.objects.filter(source_ref=f"session:{session.id}:q1").update(created_at=moment)
    assert XPTransaction.objects.count() == 0
    assert activity.runs(_days(user), DAY + timedelta(days=2)).current == 3


def test_a_wrong_answer_and_a_repeat_mark_the_day_once(user):
    session = _daily(user)
    with patch(NOW, return_value=datetime(2026, 11, 13, 0, 30, tzinfo=PARIS)):
        _answer_daily(user, session, "a")
        _answer_daily(user, session, "a")
    assert _streak(user) == (1, DAY)


def test_an_invalid_answer_marks_nothing(user):
    assert _answer_daily(user, _daily(user), "").status_code == 400
    assert _streak(user) is None


def test_a_failed_save_leaves_no_day_marked(user):
    session = _daily(user)
    with patch.object(DailySession, "save", side_effect=RuntimeError), pytest.raises(RuntimeError):
        _answer_daily(user, session)
    assert _streak(user) is None
    assert not Attempt.objects.exists()


def test_a_review_answer_marks_the_day(user):
    review = ReviewSession.objects.create(user=user, date=DAY, mode="due", items=[ITEM])
    response = _client(user).post(
        f"/api/core/review/{review.id}/answer/", {"item_id": "q1", "answer": "a"}, format="json"
    )
    assert response.status_code == 200, response.data
    assert _streak(user) == (1, session_date(user))


def test_a_follow_up_answer_marks_the_day(user):
    followup = FollowUp.objects.create(
        user=user,
        daily_session=_daily(user),
        item_id="q1",
        kind="more",
        status="done",
        practice=[{**ITEM, "id": "1"}],
    )
    url = f"/api/core/followups/{followup.id}/answer/"
    response = _client(user).post(url, {"number": "1", "answer": "b"}, format="json")
    assert response.status_code == 200, response.data
    assert _streak(user) == (1, session_date(user))


def test_a_writing_answer_marks_the_day_and_a_skip_does_not(user):
    session = _daily(user)
    url = "/api/core/today/practice/"
    body = {"session_id": session.id, "item_id": "w1"}
    with patch("apps.core.practice.tasks.mark_practice_answer.delay"):
        assert _client(user).post(url, {**body, "skip": True}, format="json").status_code == 200
        assert _streak(user) is None
        PracticeAnswer.objects.all().delete()
        body["text"] = "Il faut que les gens prennent le bus en ville."
        assert _client(user).post(url, body, format="json").status_code == 200
    assert _streak(user) == (1, session_date(user))


def test_a_background_attempt_marks_no_day(user):
    record_attempt(
        user,
        source="core_write",
        source_ref="practice:1",
        skill="writing",
        is_correct=True,
        created_at=timezone.now(),
    )
    assert _streak(user) is None


# ---------------------------------------------------------------- a streak that fails


def test_a_failing_streak_keeps_a_daily_answer(user, broken_streak):
    session = _daily(user)
    response = _answer_daily(user, session, "a")
    assert response.status_code == 200, response.data
    session.refresh_from_db()
    assert session.answers["q1"]["given"] == "a"
    assert Attempt.objects.filter(source="core_session").count() == 1


def test_a_failing_streak_keeps_a_review_answer(user, broken_streak):
    review = ReviewSession.objects.create(user=user, date=DAY, mode="due", items=[ITEM])
    response = _client(user).post(
        f"/api/core/review/{review.id}/answer/", {"item_id": "q1", "answer": "a"}, format="json"
    )
    assert response.status_code == 200, response.data
    review.refresh_from_db()
    assert review.answers["q1"]["given"] == "a"
    assert Attempt.objects.filter(source="core_review").count() == 1


def test_a_failing_streak_keeps_a_follow_up_answer(user, broken_streak):
    followup = FollowUp.objects.create(
        user=user,
        daily_session=_daily(user),
        item_id="q1",
        kind="more",
        status="done",
        practice=[{**ITEM, "id": "1"}],
    )
    url = f"/api/core/followups/{followup.id}/answer/"
    response = _client(user).post(url, {"number": "1", "answer": "b"}, format="json")
    assert response.status_code == 200, response.data
    assert response.data["correct"] is True
    followup.refresh_from_db()
    assert followup.practice_answers["1"]["given"] == "b"


def test_a_failing_streak_keeps_a_writing_answer_and_its_marking(
    user, broken_streak, caplog, django_capture_on_commit_callbacks
):
    text = "Il faut que les gens prennent le bus en ville."
    body = {"session_id": _daily(user).id, "item_id": "w1", "text": text}
    with (
        patch("apps.core.practice.tasks.mark_practice_answer.delay") as delay,
        django_capture_on_commit_callbacks(execute=True),
    ):
        response = _client(user).post("/api/core/today/practice/", body, format="json")
    assert response.status_code == 200, response.data
    assert PracticeAnswer.objects.get().given == text
    delay.assert_called_once()
    assert "check_streak failed" in caplog.text
    assert text not in caplog.text
