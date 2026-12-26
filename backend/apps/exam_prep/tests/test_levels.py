"""What an exam attempt weighs, the most a lone writing task can show, and the hub's estimate."""

import json
from datetime import timedelta
from io import StringIO
from unittest.mock import MagicMock, patch

import pytest
from django.core.management import call_command
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.utils import timezone
from rest_framework.test import APIClient

from apps.exam_prep.exam_mode import complete_exam, pause_session, unpause_session
from apps.exam_prep.levels import attempt_weight, capped_level, higher_level
from apps.exam_prep.models import ExamExercise, ExamProgress, ExamResponse, ExamSession
from apps.exam_prep.tasks import close_expired_exam_sessions
from apps.exam_prep.tests.test_writing_start_draft import _set
from tests.factories import UserFactory

START = "/api/exam-prep/sessions/start/"
HUB = "/api/exam-prep/hub/"
ROUTER = "apps.exam_prep.tasks.create_llm_router"
WORDS = {1: 80, 2: 130, 3: 150}


@pytest.mark.parametrize(
    "kind,timed,weight",
    [
        ("exam_full", True, 3),
        ("exam_full", False, 2),
        ("exam_short", True, 2),
        ("exam_short", False, 1),
        ("practice", True, 0.5),
        ("practice", False, 0.5),
    ],
)
def test_attempt_weight(kind, timed, weight):
    assert attempt_weight(kind, timed) == weight


@pytest.mark.parametrize(
    "level,task,expected",
    [
        ("C1", 1, "B1"),
        ("B1", 1, "B1"),
        ("A2", 1, "A2"),
        ("C2", 2, "B2"),
        ("C2", 3, "C2"),
        ("C1", None, "C1"),
        ("", 1, ""),
    ],
)
def test_capped_level(level, task, expected):
    assert capped_level(level, task) == expected


@pytest.mark.parametrize(
    "a,b,expected",
    [("A2", "B1", "B1"), ("C1", "B2", "C1"), ("", "A1", "A1"), ("A1", "", "A1"), ("", "", "")],
)
def test_higher_level(a, b, expected):
    assert higher_level(a, b) == expected


# ---- Sessions ----------------------------------------------------------------


@pytest.fixture
def user(db):
    return UserFactory(target_language="fr")


@pytest.fixture
def client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


def _ce():
    return ExamExercise.objects.create(
        section="CE",
        cefr_level="A1",
        title="CE",
        language="fr",
        content={
            "text_fr": "Texte",
            "questions": [
                {"prompt": f"Q{i}", "options": ["a", "b"], "correct_answer": "a"} for i in range(2)
            ],
        },
    )


# kind, section and task of each exam, with its weight with and without timer.
EXAMS = [
    pytest.param({"section": "CE", "kind": "exam_short"}, 2, 1, id="ce_short"),
    pytest.param({"section": "EE", "kind": "exam_full"}, 3, 2, id="writing_full"),
    pytest.param({"section": "EE", "kind": "exam_short", "task_number": 1}, 2, 1, id="one_task"),
]


def _start(client, exam, timed=True):
    if exam["section"] == "EE":
        if not ExamExercise.objects.filter(section="EE", bank_id__isnull=False).exists():
            _set()
    elif not ExamExercise.objects.filter(section="CE").exists():
        _ce()
    r = client.post(START, {**exam, "timed": timed}, format="json")
    assert r.status_code == 201, r.content
    return ExamSession.objects.get(pk=r.json()["session_id"])


def _closed_weight(session):
    session.refresh_from_db()
    assert session.completed_at is not None
    return session.weight


@pytest.mark.parametrize("timed", [True, False])
@pytest.mark.parametrize("exam,with_timer,without", EXAMS)
def test_weight_when_the_learner_closes(client, exam, with_timer, without, timed):
    session = _start(client, exam, timed)
    r = client.post(f"/api/exam-prep/sessions/{session.id}/complete/")
    assert r.status_code == 200, r.content
    assert _closed_weight(session) == (with_timer if timed else without)


@pytest.mark.parametrize("exam,with_timer,without", EXAMS)
def test_weight_when_the_deadline_closes(client, exam, with_timer, without):
    session = _start(client, exam)
    ExamSession.objects.filter(pk=session.pk).update(
        deadline_at=timezone.now() - timedelta(minutes=1)
    )
    assert client.get(f"/api/exam-prep/sessions/{session.id}/resume/").json()["completed"] is True
    assert _closed_weight(session) == with_timer


@pytest.mark.parametrize("exam,with_timer,without", EXAMS)
def test_weight_when_the_cleanup_closes(client, exam, with_timer, without):
    expired = _start(client, exam)
    ExamSession.objects.filter(pk=expired.pk).update(
        deadline_at=timezone.now() - timedelta(minutes=1)
    )
    assert close_expired_exam_sessions() == 1
    assert _closed_weight(expired) == with_timer

    idle = _start(client, exam, timed=False)
    ExamSession.objects.filter(pk=idle.pk).update(
        last_activity_at=timezone.now() - timedelta(days=8)
    )
    assert close_expired_exam_sessions() == 1
    assert _closed_weight(idle) == without


@pytest.mark.parametrize("exam,with_timer,without", EXAMS)
def test_weight_when_a_new_test_replaces_it(client, exam, with_timer, without):
    old = _start(client, exam, timed=False)
    _start(client, exam)
    assert _closed_weight(old) == without


@pytest.mark.parametrize("exam,with_timer,without", EXAMS)
def test_a_pause_does_not_change_the_weight(client, exam, with_timer, without):
    session = _start(client, exam)
    now = session.started_at
    assert pause_session(session, now + timedelta(seconds=10)) is None
    assert unpause_session(session, now + timedelta(seconds=70)) is None
    assert pause_session(session, now + timedelta(seconds=80)) is None
    # Closed while paused.
    assert complete_exam(session, now + timedelta(seconds=90)) is not None
    assert _closed_weight(session) == with_timer
    assert session.pause_count == 2


@pytest.mark.parametrize("mode", ["practice", "mock"])
def test_practice_weighs_half(client, user, mode):
    session = _practice(client, user, "CE", 1, 2, mode=mode)
    assert _closed_weight(session) == 0.5


# ---- Levels ------------------------------------------------------------------


def _reply(score):
    r = MagicMock()
    r.content = json.dumps({"score": score, "max_score": 20, "feedback_fr": "Bien."})
    r.provider = "gemini"
    return r


def _write(client, capture, score, kind="exam_full", **extra):
    """A writing exam with every task in its range, each marked `score` out of 20."""
    session = _start(client, {"section": "EE", "kind": kind, **extra})
    by_id = ExamExercise.objects.in_bulk([d["exercise_id"] for d in session.drawn])
    for exercise_id, exercise in by_id.items():
        text = " ".join(["mot"] * WORDS[exercise.content["task_number"]])
        r = client.post(
            f"/api/exam-prep/sessions/{session.id}/draft/",
            {"exercise_id": exercise_id, "text": text, "seq": 1},
            format="json",
        )
        assert r.status_code == 200, r.content
    with patch(ROUTER) as router, capture(execute=True):
        router.return_value.generate.return_value = _reply(score)
        r = client.post(f"/api/exam-prep/sessions/{session.id}/complete/")
    assert r.status_code == 200, r.content
    session.refresh_from_db()
    return session


def _practice(client, user, section, score, max_score, mode="practice", level="B1"):
    """A practice session at a picked level, closed with this score."""
    session = ExamSession.objects.create(
        user=user, section=section, cefr_level=level, mode=mode, max_score=max_score
    )
    ExamResponse.objects.create(
        session=session,
        exercise=ExamExercise.objects.create(section=section, cefr_level=level, title="P"),
        user_answer="a",
        score=score,
        max_score=max_score,
        grading_status=ExamResponse.GRADING_DONE,
    )
    r = client.post(f"/api/exam-prep/sessions/{session.id}/complete/")
    assert r.status_code == 200, r.content
    return session


def _estimate(client, section="EE"):
    sections = client.get(HUB).json()["sections"]
    return next(s for s in sections if s["code"] == section)["estimated_cefr"]


@pytest.mark.parametrize("task,level", [(1, "B1"), (2, "B2"), (3, "C2")])
def test_one_task_shows_at_most_its_ceiling(
    client, django_capture_on_commit_callbacks, task, level
):
    session = _write(
        client, django_capture_on_commit_callbacks, 20, kind="exam_short", task_number=task
    )
    # The score is the grader's; only the level is held back.
    assert (session.score, session.cefr_level) == (20, level)
    result = client.get(f"/api/exam-prep/sessions/{session.id}/resume/").json()["result"]
    assert (result["percentage"], result["cefr_estimate"]) == (100, level)


def test_a_full_test_has_no_ceiling(client, django_capture_on_commit_callbacks):
    session = _write(client, django_capture_on_commit_callbacks, 20)
    assert session.cefr_level == "C2"
    assert _estimate(client) == "C2"


def test_hub_estimate_respects_the_ceiling_and_is_never_lowered(
    client, user, django_capture_on_commit_callbacks
):
    _write(client, django_capture_on_commit_callbacks, 20, kind="exam_short", task_number=1)
    assert _estimate(client) == "B1"
    assert ExamProgress.objects.get(user=user, section="EE").best_score_pct == 100

    # 55 % is A2: weaker, so nothing moves, and the 100 % above does not leak in as C2.
    _practice(client, user, "EE", 11, 20)
    assert _estimate(client) == "B1"
    # 80 % is B2: practice still raises it, though the best score stays 100 %.
    _practice(client, user, "EE", 16, 20, level="C1")
    assert _estimate(client) == "B2"
    _write(client, django_capture_on_commit_callbacks, 20, kind="exam_short", task_number=1)
    assert _estimate(client) == "B2"


def test_hub_estimate_of_practice_follows_the_score_up_to_its_level(client, user):
    _practice(client, user, "CE", 8, 10, level="C2")
    assert _estimate(client, "CE") == "B2"
    _practice(client, user, "CE", 3, 10, level="C2")
    assert _estimate(client, "CE") == "B2"
    # All right at A1 shows A1, so nothing moves.
    _practice(client, user, "CE", 10, 10, level="A1")
    assert _estimate(client, "CE") == "B2"
    _practice(client, user, "CE", 10, 10, level="C1")
    assert _estimate(client, "CE") == "C1"


@pytest.mark.parametrize("mode", ["practice", "mock"])
@pytest.mark.parametrize(
    "level,score,shown", [("A1", 95, "A1"), ("B1", 100, "B1"), ("B1", 55, "A2"), ("A1", 10, "")]
)
def test_practice_shows_at_most_the_level_of_its_exercises(client, user, mode, level, score, shown):
    session = _practice(client, user, "CE", score, 100, mode=mode, level=level)
    result = client.get(f"/api/exam-prep/sessions/{session.id}/").json()["result"]
    assert (result["percentage"], result["cefr_estimate"]) == (score, shown)
    assert _estimate(client, "CE") == shown


# ---- Estimates stored too high -------------------------------------------------


def _recount(*args):
    out = StringIO()
    call_command("recount_exam_levels", *args, stdout=out)
    return out.getvalue()


def _stored(user, section, level):
    ExamProgress.objects.filter(user=user, section=section).update(estimated_cefr_level=level)


def test_recount_lowers_an_estimate_to_what_the_sessions_show(client, user):
    _practice(client, user, "CE", 95, 100, level="A1")
    _practice(client, user, "CE", 55, 100, level="B1")
    _stored(user, "CE", "C2")
    shown = _recount("--dry-run")
    assert "CE C2 -> A2" in shown and "Would change: 1" in shown
    assert _estimate(client, "CE") == "C2"
    assert "Changed: 1" in _recount()
    assert _estimate(client, "CE") == "A2"
    assert ExamProgress.objects.get(user=user, section="CE").best_score_pct == 95
    assert "Changed: 0" in _recount()


def test_recount_keeps_what_an_exam_showed_and_leaves_training_out(
    client, user, django_capture_on_commit_callbacks
):
    _practice(client, user, "EE", 100, 100, level="A1")
    _write(client, django_capture_on_commit_callbacks, 20, kind="exam_short", task_number=2)
    ExamSession.objects.create(
        user=user,
        section="EE",
        cefr_level="C1",
        kind="training",
        score=20,
        max_score=20,
        completed_at=timezone.now(),
    )
    _stored(user, "EE", "C2")
    _recount()
    assert _estimate(client) == "B2"


def test_recount_never_raises_and_leaves_an_estimate_with_no_sessions(client, user):
    _practice(client, user, "CE", 100, 100, level="B1")
    _stored(user, "CE", "A2")
    ExamProgress.objects.create(user=user, section="CO", estimated_cefr_level="C1")
    assert "Changed: 0" in _recount()
    assert (_estimate(client, "CE"), _estimate(client, "CO")) == ("A2", "C1")


# ---- Migration ---------------------------------------------------------------

BEFORE = [("exam_prep", "0011_response_grading_queued_at")]
AFTER = [("exam_prep", "0012_session_weight")]


def _migrate(targets):
    executor = MigrationExecutor(connection)
    executor.loader.build_graph()
    executor.migrate(targets)
    return executor.loader.project_state(targets).apps


# drawn, the exercise's content: the task is not known in any of these.
ODD_ROWS = {
    "no exercise_id": ([{"question_index": 0}], None),
    "exercise_id not a number": ([{"exercise_id": [1], "question_index": 0}], None),
    "item not a dict": (["x"], None),
    "drawn a dict": ({"exercise_id": 1}, None),
    "drawn a string": ("x", None),
    "drawn a number": (7, None),
    "content a list": ("the exercise", ["task_number"]),
    "content a string": ("the exercise", "task_number"),
    "task_number a string": ("the exercise", {"task_number": "1"}),
    "task_number a list": ("the exercise", {"task_number": [1]}),
    "task_number a boolean": ("the exercise", {"task_number": True}),
    "task_number null": ("the exercise", {"task_number": None}),
}


@pytest.mark.django_db(transaction=True)
def test_migration_takes_odd_json_as_a_task_not_known():
    user = UserFactory(target_language="fr")
    try:
        old = _migrate(BEFORE)
        Exercise = old.get_model("exam_prep", "ExamExercise")
        Session = old.get_model("exam_prep", "ExamSession")

        def session(drawn):
            return Session.objects.create(
                user_id=user.pk,
                section="EE",
                kind="exam_short",
                mode="mock",
                drawn=drawn,
                cefr_level="C2",
                score=20,
                max_score=20,
                completed_at=timezone.now(),
            ).pk

        def exercise(content):
            return Exercise.objects.create(
                section="EE", cefr_level="B1", title="t", content=content
            ).pk

        names = {}
        for name, (drawn, content) in ODD_ROWS.items():
            if drawn == "the exercise":
                drawn = [{"exercise_id": exercise(content), "question_index": 0}]
            names[session(drawn)] = name
        # A sound row beside them is still capped.
        names[session([{"exercise_id": exercise({"task_number": 1}), "question_index": 0}])] = "ok"

        new = _migrate(AFTER)
        rows = new.get_model("exam_prep", "ExamSession").objects.all()
        assert {names[r.pk]: (r.weight, r.cefr_level) for r in rows} == {
            **{name: (2, "C2") for name in ODD_ROWS},
            "ok": (2, "B1"),
        }
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())


@pytest.mark.django_db(transaction=True)
def test_migration_weighs_old_sessions_and_caps_single_tasks():
    user, full_taker, gone_taker, reader = (UserFactory(target_language="fr") for _ in range(4))
    try:
        old = _migrate(BEFORE)
        Exercise = old.get_model("exam_prep", "ExamExercise")
        Session = old.get_model("exam_prep", "ExamSession")
        Progress = old.get_model("exam_prep", "ExamProgress")
        tasks = {
            n: Exercise.objects.create(
                section="EE", cefr_level="B1", title=str(n), content={"task_number": n}
            ).pk
            for n in (1, 2, 3)
        }
        gone = max(tasks.values()) + 1000

        def session(owner, section, kind, *, timed=True, drawn=(), level="C2", pct=100, done=True):
            return Session.objects.create(
                user_id=owner.pk,
                section=section,
                kind=kind,
                mode="practice" if kind == "practice" else "mock",
                timed=timed,
                drawn=[{"exercise_id": pk, "question_index": 0} for pk in drawn],
                cefr_level=level if done else "",
                score=pct / 5 if done else None,
                max_score=20,
                completed_at=timezone.now() if done else None,
            ).pk

        def progress(owner, section, level):
            return Progress.objects.create(
                user_id=owner.pk, section=section, best_score_pct=100, estimated_cefr_level=level
            ).pk

        everything = list(tasks.values())
        expected = {
            session(user, "EE", "exam_short", drawn=[tasks[1]]): (2, "B1"),
            session(user, "EE", "exam_short", timed=False, drawn=[tasks[2]]): (1, "B2"),
            session(user, "EE", "exam_short", drawn=[tasks[1]], level="A2", pct=55): (2, "A2"),
            session(user, "EE", "exam_short", drawn=[tasks[1]], level="", pct=10): (2, ""),
            session(user, "EE", "exam_short", drawn=[tasks[1]], done=False): (2, ""),
            session(user, "CE", "exam_short", drawn=[1, 1]): (2, "C2"),
            session(user, "CE", "exam_short", timed=False, drawn=[1, 1]): (1, "C2"),
            session(user, "CE", "practice", level="B2"): (0.5, "B2"),
            session(user, "EE", "practice", level="C1", done=False): (0.5, ""),
            # Another learner's full tests, and a single task: the full test keeps the estimate.
            session(full_taker, "EE", "exam_full", drawn=everything): (3, "C2"),
            session(full_taker, "EE", "exam_full", timed=False, drawn=everything): (2, "C2"),
            session(full_taker, "EE", "exam_short", drawn=[tasks[3]]): (2, "C2"),
            session(full_taker, "EE", "exam_short", drawn=[tasks[1]]): (2, "B1"),
            # Its exercise is gone: the task is not known, so the level stays.
            session(gone_taker, "EE", "exam_short", drawn=[gone]): (2, "C2"),
            session(gone_taker, "EE", "exam_short", drawn=[]): (2, "C2"),
            # A single task, then practice picked at A1 and scored 80 %.
            session(reader, "EE", "exam_short", drawn=[tasks[1]]): (2, "B1"),
            session(reader, "EE", "practice", level="A1", pct=80): (0.5, "A1"),
        }
        estimates = {
            progress(user, "EE", "C2"): "B2",
            progress(user, "CE", "C2"): "C2",
            progress(full_taker, "EE", "C2"): "C2",
            progress(gone_taker, "EE", "C2"): "C2",
            progress(reader, "EE", "C2"): "B2",
        }

        new = _migrate(AFTER)
        Session = new.get_model("exam_prep", "ExamSession")
        Progress = new.get_model("exam_prep", "ExamProgress")
        rows = Session.objects.values_list("pk", "weight", "cefr_level")
        assert {pk: (weight, level) for pk, weight, level in rows} == expected
        assert dict(Progress.objects.values_list("pk", "estimated_cefr_level")) == estimates
        assert set(Progress.objects.values_list("best_score_pct", flat=True)) == {100}

        # Backwards nothing is undone: the column goes, the levels stay.
        old = _migrate(BEFORE)
        levels = dict(
            old.get_model("exam_prep", "ExamSession").objects.values_list("pk", "cefr_level")
        )
        assert levels == {pk: level for pk, (_, level) in expected.items()}
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())
