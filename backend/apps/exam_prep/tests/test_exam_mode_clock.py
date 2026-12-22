"""Exam mode: the clock of a session, paused, resumed and untimed."""

from datetime import UTC, datetime, timedelta

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from apps.exam_prep.exam_mode import (
    DEADLINE_GRACE_SECONDS,
    INACTIVE_CLOSE_DAYS,
    check_answer_allowed,
    clock_state,
    close_if_expired,
    complete_exam,
    exam_result,
    pause_session,
    time_used_seconds,
    unpause_session,
)
from apps.exam_prep.models import ExamExercise, ExamSession
from tests.factories import UserFactory

pytestmark = pytest.mark.django_db

T0 = datetime(2026, 12, 22, 10, 0, tzinfo=UTC)


def at(seconds):
    return T0 + timedelta(seconds=seconds)


@pytest.fixture
def user():
    return UserFactory(target_language="fr")


@pytest.fixture
def exercise():
    return ExamExercise.objects.create(
        section="CE",
        cefr_level="A1",
        title="CE A1",
        language="fr",
        content={
            "text_fr": "Texte",
            "questions": [{"prompt": "Q0", "options": ["a", "b"], "correct_answer": "a"}],
        },
    )


@pytest.fixture
def make_session(user, exercise):
    def make(**fields):
        values = {
            "user": user,
            "section": "CE",
            "mode": "mock",
            "kind": "exam_short",
            "language": "fr",
            "drawn": [{"exercise_id": exercise.id, "question_index": 0}],
            "time_limit_seconds": 900,
            "deadline_at": at(900),
            "max_score": 1,
            **fields,
        }
        session = ExamSession.objects.create(**values)
        # started_at is auto_now_add, so it is fixed after the insert.
        ExamSession.objects.filter(pk=session.pk).update(started_at=T0)
        session.refresh_from_db()
        return session

    return make


def stored(session):
    return ExamSession.objects.get(pk=session.pk)


def test_new_fields_defaults(make_session):
    s = make_session()
    assert s.timed is True
    assert s.paused_at is None
    assert s.paused_seconds == 0
    assert s.pause_count == 0
    assert s.last_activity_at is None
    assert s.is_paused is False
    assert INACTIVE_CLOSE_DAYS == 7


def test_pause_sets_paused_at_and_is_idempotent(make_session):
    s = make_session()
    assert pause_session(s, T0) is None
    assert s.is_paused is True
    assert pause_session(s, at(30)) is None
    for row in (s, stored(s)):
        assert row.paused_at == T0
        assert row.last_activity_at == T0
        assert row.pause_count == 0


def test_unpause_moves_deadline_by_pause_length(make_session):
    s = make_session()
    pause_session(s, at(100))
    assert unpause_session(s, at(700)) is None
    for row in (s, stored(s)):
        assert row.deadline_at == at(1500)
        assert row.paused_seconds == 600
        assert row.pause_count == 1
        assert row.paused_at is None
        assert row.last_activity_at == at(700)
    assert clock_state(s, at(700))["remaining_seconds"] == 800


def test_unpause_loses_no_time_to_fractions_of_a_second(make_session):
    s = make_session()
    for paused, resumed in [(100.25, 700.95), (710.9, 712.4), (800.1, 800.8)]:
        before = stored(s).deadline_at - at(paused)
        pause_session(s, at(paused))
        unpause_session(s, at(resumed))
        assert stored(s).deadline_at - at(resumed) == before
        assert s.deadline_at - at(resumed) == before


def test_unpause_when_running_is_noop(make_session):
    s = make_session()
    assert unpause_session(s, at(100)) is None
    row = stored(s)
    assert row.deadline_at == at(900)
    assert row.paused_seconds == 0
    assert row.pause_count == 0
    assert row.last_activity_at is None


def test_pause_after_deadline_refused(make_session):
    s = make_session()
    assert pause_session(s, at(900 + DEADLINE_GRACE_SECONDS + 1)) == "deadline_passed"
    assert stored(s).paused_at is None


def test_pause_within_grace_allowed(make_session):
    s = make_session()
    assert pause_session(s, at(900 + DEADLINE_GRACE_SECONDS)) is None
    assert clock_state(s, at(2000))["remaining_seconds"] == 0


def test_pause_completed_refused(make_session):
    s = make_session(completed_at=at(50))
    assert pause_session(s, at(100)) == "completed"
    assert unpause_session(s, at(100)) == "completed"
    assert stored(s).paused_at is None


def test_clock_state_frozen_while_paused(make_session):
    s = make_session()
    pause_session(s, at(100))
    assert clock_state(s, at(5000)) == {
        "timed": True,
        "paused": True,
        "paused_at": at(100),
        "deadline_at": at(900),
        "started_at": T0,
        "server_now": at(5000),
        "pause_count": 0,
        "remaining_seconds": 800,
        "elapsed_seconds": 100,
    }


def test_untimed_clock_state(make_session):
    s = make_session(timed=False, deadline_at=None, time_limit_seconds=0, paused_seconds=40)
    state = clock_state(s, at(100))
    assert state["timed"] is False
    assert state["remaining_seconds"] is None
    assert state["elapsed_seconds"] == 60
    assert clock_state(s, T0)["elapsed_seconds"] == 0


def test_untimed_pause_and_unpause(make_session):
    s = make_session(timed=False, deadline_at=None, time_limit_seconds=0)
    assert pause_session(s, at(5000)) is None
    assert unpause_session(s, at(5060)) is None
    row = stored(s)
    assert row.deadline_at is None
    assert row.paused_seconds == 60
    assert row.pause_count == 1


def test_answer_refused_while_paused(make_session, exercise):
    s = make_session()
    pause_session(s, at(100))
    assert check_answer_allowed(s, exercise.id, 0, "a", at(110)) == "paused"
    # Paused comes before every other reason, the old deadline included.
    assert check_answer_allowed(s, exercise.id, 9, "a", at(5000)) == "paused"


def test_close_if_expired_skips_paused_and_untimed(make_session):
    paused = make_session()
    pause_session(paused, at(100))
    assert close_if_expired(paused, at(5000)) is False
    untimed = make_session(timed=False, deadline_at=None)
    assert close_if_expired(untimed, at(5000)) is False
    assert stored(paused).completed_at is None
    assert stored(untimed).completed_at is None


def test_close_if_expired_sees_a_pause_taken_elsewhere(make_session):
    s = make_session()
    pause_session(stored(s), at(100))
    assert close_if_expired(s, at(5000)) is False
    assert stored(s).completed_at is None


def test_complete_while_paused_folds_pause(make_session):
    s = make_session()
    pause_session(s, at(300))
    result = complete_exam(s, at(900))
    row = stored(s)
    assert row.paused_seconds == 600
    assert row.paused_at is None
    # Quitting from the pause screen still counts the pause taken.
    assert row.pause_count == 1
    assert result["pause_count"] == 1
    assert result["time_used_seconds"] == 300
    assert exam_result(row)["time_used_seconds"] == 300


def test_idle_close_counts_time_after_last_activity_as_away(make_session):
    s = make_session(timed=False, deadline_at=None, time_limit_seconds=0)
    ExamSession.objects.filter(pk=s.pk).update(last_activity_at=at(600))
    now = at(600) + timedelta(days=8)
    result = complete_exam(s, now, by_learner=False, idle_before=now - timedelta(days=7))
    row = stored(s)
    assert result["time_used_seconds"] == 600
    assert row.paused_seconds == 8 * 86400
    assert row.pause_count == 0


def test_idle_close_of_a_paused_session_folds_the_pause_once(make_session):
    s = make_session(timed=False, deadline_at=None, time_limit_seconds=0)
    pause_session(s, at(600))
    now = at(600) + timedelta(days=8)
    result = complete_exam(s, now, by_learner=False, idle_before=now - timedelta(days=7))
    assert result["time_used_seconds"] == 600
    assert stored(s).paused_seconds == 8 * 86400


def test_idle_close_skips_a_session_active_again(make_session):
    s = make_session(timed=False, deadline_at=None, time_limit_seconds=0)
    now = at(600) + timedelta(days=8)
    # The learner answered after the cleanup task picked the session.
    ExamSession.objects.filter(pk=s.pk).update(last_activity_at=now - timedelta(minutes=1))
    assert complete_exam(s, now, by_learner=False, idle_before=now - timedelta(days=7)) is None
    assert stored(s).completed_at is None


def test_untimed_time_used_not_capped(make_session):
    s = make_session(timed=False, deadline_at=None, time_limit_seconds=0, completed_at=at(1200))
    assert time_used_seconds(s) == 1200


def test_timed_time_used_capped(make_session):
    s = make_session(completed_at=at(1200))
    assert time_used_seconds(s) == 900


def test_result_reports_clock(make_session):
    s = make_session(timed=False, deadline_at=None, pause_count=2, completed_at=at(60))
    result = exam_result(s)
    assert result["timed"] is False
    assert result["pause_count"] == 2


@pytest.mark.django_db(transaction=True)
def test_migration_backfills_last_activity():
    executor = MigrationExecutor(connection)
    before = [("exam_prep", "0008_exam_mode_session")]
    executor.migrate(before)
    try:
        apps = executor.loader.project_state(before).apps
        user = UserFactory()
        old = apps.get_model("exam_prep", "ExamSession").objects.create(
            user_id=user.pk, section="CE"
        )

        executor = MigrationExecutor(connection)
        target = [("exam_prep", "0009_exam_session_clock")]
        executor.migrate(target)
        after = executor.loader.project_state(target).apps
        row = after.get_model("exam_prep", "ExamSession").objects.get(pk=old.pk)
        assert row.last_activity_at == row.started_at
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())
