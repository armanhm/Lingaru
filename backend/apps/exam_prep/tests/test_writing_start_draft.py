"""The TCF writing test: word count, starting, saving drafts and resuming."""

import random
from datetime import timedelta
from unittest.mock import patch

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.exam_prep.exam_mode import close_if_expired
from apps.exam_prep.models import ExamExercise, ExamResponse, ExamSession
from apps.exam_prep.writing import count_words, draw_writing_test
from apps.exam_prep.writing_bank import TASK_LEVELS, TASK_RANGES
from tests.factories import UserFactory

pytestmark = pytest.mark.django_db

START = "/api/exam-prep/sessions/start/"
HUB = "/api/exam-prep/hub/"


def _row(set_id, number, checked=True, **extra):
    low, high = TASK_RANGES[number]
    return ExamExercise.objects.create(
        section="EE",
        language="fr",
        cefr_level=TASK_LEVELS[number],
        title=f"{set_id} {number}",
        bank_id=f"{set_id}-t{number}",
        checked=checked,
        content={
            "set_id": set_id,
            "task_number": number,
            "word_min": low,
            "word_max": high,
            "prompt_fr": f"Sujet {set_id} {number}",
            "rubric": "Secret rubric",
            "documents": [{"title": "Pour", "text": "Oui"}] if number == 3 else [],
        },
        **extra,
    )


def _set(set_id="tcf-ee-001", checked=True):
    return [_row(set_id, n, checked) for n in (1, 2, 3)]


@pytest.fixture
def user():
    return UserFactory(target_language="fr")


@pytest.fixture
def client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


def _start(client, kind="exam_full", **extra):
    return client.post(START, {"section": "EE", "kind": kind, **extra}, format="json")


def _session(client, kind="exam_full", **extra):
    r = _start(client, kind, **extra)
    assert r.status_code == 201, r.content
    return ExamSession.objects.get(pk=r.json()["session_id"])


def _draft(client, session, exercise_id, text="Bonjour", seq=1):
    return client.post(
        f"/api/exam-prep/sessions/{session.id}/draft/",
        {"exercise_id": exercise_id, "text": text, "seq": seq},
        format="json",
    )


def _first(session):
    return session.drawn[0]["exercise_id"]


@pytest.mark.parametrize(
    "text, words",
    [
        ("l'école est là", 3),
        ("c'est-à-dire", 1),
        ("Bonjour ! « Salut » ?", 2),
        ("   ", 0),
        ("?? !!", 0),
        ("3 pommes", 2),
        ("_ un\n\ndeux", 2),
    ],
)
def test_count_words_rule(text, words):
    assert count_words(text) == words


def test_start_full_draws_one_set_in_order(client):
    rows = [_row("tcf-ee-001", n) for n in (3, 1, 2)]
    by_number = {r.content["task_number"]: r.id for r in rows}
    r = _start(client)
    assert r.status_code == 201
    body = r.json()
    session = ExamSession.objects.get(pk=body["session_id"])
    assert (session.section, session.kind, session.mode) == ("EE", "exam_full", "mock")
    assert session.drawn == [{"exercise_id": by_number[n], "question_index": 0} for n in (1, 2, 3)]
    assert session.time_limit_seconds == 3600
    assert session.max_score == 20
    assert abs((session.deadline_at - session.started_at).total_seconds() - 3600) < 2
    assert body["timed"] is True
    assert [e["task_number"] for e in body["exercises"]] == [1, 2, 3]
    assert "drafts" not in body


def test_start_untimed_has_no_deadline(client):
    _set()
    session = _session(client, timed=False)
    assert session.deadline_at is None
    assert session.time_limit_seconds == 3600


@pytest.mark.parametrize("number, seconds", [(1, 900), (2, 1200), (3, 1500)])
def test_start_one_task(client, number, seconds):
    rows = _set()
    session = _session(client, "exam_short", task_number=number)
    assert session.kind == "exam_short"
    assert session.drawn == [{"exercise_id": rows[number - 1].id, "question_index": 0}]
    assert session.time_limit_seconds == seconds
    assert session.max_score == 20


@pytest.mark.parametrize("extra", [{}, {"task_number": 0}, {"task_number": 4}])
def test_start_one_task_requires_task_number(client, extra):
    _set()
    assert _start(client, "exam_short", **extra).status_code == 400
    assert not ExamSession.objects.exists()


def test_start_writing_404_when_nothing_checked(client):
    _set(checked=False)
    assert _start(client).status_code == 404
    assert _start(client, "exam_short", task_number=1).status_code == 404
    assert not ExamSession.objects.exists()


def test_start_writing_is_french_only():
    _set()
    c = APIClient()
    c.force_authenticate(UserFactory(target_language="en"))
    r = _start(c)
    assert r.status_code == 403
    assert r.json()["code"] == "french_only"


@pytest.mark.parametrize("section", ["CE", "CO", "EO"])
def test_full_exam_is_for_writing_only(client, section):
    r = client.post(START, {"section": section, "kind": "exam_full"}, format="json")
    assert r.status_code == 400
    assert r.json()["code"] == "section_not_supported"


@pytest.mark.parametrize("kind, number", [("exam_full", None), ("exam_short", 2)])
def test_draw_prefers_untaken_set(user, kind, number):
    a = _set("tcf-ee-001")
    b = _set("tcf-ee-002")
    # Taken: task 2 of set A, in an older finished session that kept its text.
    old = ExamSession.objects.create(
        user=user,
        section="EE",
        kind="exam_short",
        drawn=[{"exercise_id": a[1].id, "question_index": 0}],
        completed_at=timezone.now(),
    )
    ExamResponse.objects.create(session=old, exercise=a[1], user_answer="Bonjour")
    expected = [e.id for e in b] if number is None else [b[1].id]
    for seed in range(20):
        drawn = draw_writing_test(user, kind, number, rng=random.Random(seed))
        assert [e.id for e in drawn] == expected


def test_draw_takes_any_set_when_all_are_taken(user):
    a = _set("tcf-ee-001")
    taken = ExamSession.objects.create(
        user=user,
        section="EE",
        kind="exam_full",
        drawn=[{"exercise_id": e.id, "question_index": 0} for e in a],
    )
    ExamResponse.objects.create(session=taken, exercise=a[0], user_answer="Bonjour")
    assert [e.id for e in draw_writing_test(user, "exam_full", None)] == [e.id for e in a]


def test_draw_does_not_count_a_test_that_kept_no_text(user):
    """A test closed with nothing written keeps no response: it was not taken."""
    a = _set("tcf-ee-001")
    b = _set("tcf-ee-002")
    ExamSession.objects.create(
        user=user,
        section="EE",
        kind="exam_full",
        drawn=[{"exercise_id": e.id, "question_index": 0} for e in a],
        completed_at=timezone.now(),
        score=0,
    )
    drawn = {
        tuple(e.id for e in draw_writing_test(user, "exam_full", None, rng=random.Random(seed)))
        for seed in range(30)
    }
    assert drawn == {tuple(e.id for e in a), tuple(e.id for e in b)}


def test_draw_ignores_unchecked_sets(user):
    _set("tcf-ee-001", checked=False)
    good = _set("tcf-ee-002")
    _row("tcf-ee-003", 1, is_active=False)
    for seed in range(10):
        rng = random.Random(seed)
        assert draw_writing_test(user, "exam_full", None, rng=rng) == good
        assert draw_writing_test(user, "exam_short", 1, rng=rng) == good[:1]


def test_payload_has_no_rubric(client):
    rows = _set()
    start = _start(client)
    resume = client.get(f"/api/exam-prep/sessions/{start.json()['session_id']}/resume/")
    for r in (start, resume):
        assert "Secret rubric" not in r.content.decode()
        third = r.json()["exercises"][2]
        assert third == {
            "id": rows[2].id,
            "title": rows[2].title,
            "task_number": 3,
            "word_min": 120,
            "word_max": 180,
            "prompt_fr": "Sujet tcf-ee-001 3",
            "documents": [{"title": "Pour", "text": "Oui"}],
        }


def test_draft_saves_and_resume_restores(client):
    _set()
    session = _session(client)
    first, second = session.drawn[0]["exercise_id"], session.drawn[1]["exercise_id"]
    before = ExamSession.objects.get(pk=session.pk).last_activity_at
    text = "  Salut Léa,\nje viens.  "
    r = _draft(client, session, first, text, 3)
    assert r.status_code == 200
    assert r.json() == {"saved_seq": 3, "stored": True}
    assert _draft(client, session, second, "", 4).status_code == 200

    response = ExamResponse.objects.get(session=session, exercise_id=first)
    assert response.user_answer == text
    assert response.grading_status == ExamResponse.GRADING_DRAFT
    assert (response.question_index, response.max_score, response.draft_seq) == (0, 20, 3)
    assert response.is_correct is None
    assert ExamSession.objects.get(pk=session.pk).last_activity_at > before

    body = client.get(f"/api/exam-prep/sessions/{session.id}/resume/").json()
    assert body["drafts"] == {
        str(first): {"text": text, "seq": 3},
        str(second): {"text": "", "seq": 4},
    }
    assert "answers" not in body


def test_stale_draft_ignored(client):
    _set()
    session = _session(client)
    _draft(client, session, _first(session), "cinq", 5)
    for seq in (4, 5):
        r = _draft(client, session, _first(session), "vieux", seq)
        assert r.status_code == 200
        assert r.json() == {"saved_seq": 5, "stored": False}
    assert ExamResponse.objects.get().user_answer == "cinq"
    assert _draft(client, session, _first(session), "six", 6).json() == {
        "saved_seq": 6,
        "stored": True,
    }
    assert ExamResponse.objects.get().user_answer == "six"


def test_equal_seq_save_is_not_stored(client):
    """An old page's in-flight save with the same seq as a stored one changes nothing,
    and the reply says so: its sender must not take its text as saved."""
    _set()
    session = _session(client)
    assert _draft(client, session, _first(session), "nouveau", 3).json() == {
        "saved_seq": 3,
        "stored": True,
    }
    r = _draft(client, session, _first(session), "ancien", 3)
    assert r.status_code == 200
    assert r.json() == {"saved_seq": 3, "stored": False}
    assert ExamResponse.objects.get().user_answer == "nouveau"


def test_draft_refused_when_paused(client):
    _set()
    session = _session(client)
    assert client.post(f"/api/exam-prep/sessions/{session.id}/pause/").status_code == 200
    r = _draft(client, session, _first(session))
    assert r.status_code == 409
    assert r.json() == {"code": "paused"}
    assert not ExamResponse.objects.exists()


def test_draft_refused_after_deadline_plus_grace(client):
    _set()
    session = _session(client)
    deadline = session.deadline_at
    with patch("django.utils.timezone.now", return_value=deadline + timedelta(seconds=9)):
        assert _draft(client, session, _first(session), "à temps", 1).status_code == 200
    with patch("django.utils.timezone.now", return_value=deadline + timedelta(seconds=11)):
        r = _draft(client, session, _first(session), "trop tard", 2)
    assert r.status_code == 409
    assert r.json() == {"code": "deadline_passed"}
    assert ExamResponse.objects.get().user_answer == "à temps"


def test_writing_exam_stays_open_during_the_draft_grace(client):
    _set()
    session = _session(client)
    deadline = session.deadline_at
    assert close_if_expired(session, deadline + timedelta(seconds=9)) is False
    assert close_if_expired(session, deadline + timedelta(seconds=11)) is True


def test_draft_refused_on_completed_session(client):
    _set()
    session = _session(client)
    session.completed_at = timezone.now()
    session.save(update_fields=["completed_at"])
    r = _draft(client, session, _first(session))
    assert r.status_code == 409
    assert r.json() == {"code": "completed"}


def test_draft_too_long(client):
    _set()
    session = _session(client)
    assert _draft(client, session, _first(session), "a" * 5000, 1).status_code == 200
    r = _draft(client, session, _first(session), "a" * 5001, 2)
    assert r.status_code == 400
    assert r.json() == {"code": "too_long"}
    assert ExamResponse.objects.get().draft_seq == 1


def test_draft_not_in_test(client):
    rows = _set()
    session = _session(client, "exam_short", task_number=1)
    r = _draft(client, session, rows[1].id)
    assert r.status_code == 400
    assert r.json() == {"code": "not_in_test"}
    assert not ExamResponse.objects.exists()


def test_draft_is_for_own_writing_exam_only(client, user):
    _set()
    session = _session(client)
    other = APIClient()
    other.force_authenticate(UserFactory(target_language="fr"))
    assert _draft(other, session, _first(session)).status_code == 404
    for wrong in (
        ExamSession.objects.create(user=user, section="EE", cefr_level="A2"),
        ExamSession.objects.create(user=user, section="CE", kind="exam_short"),
    ):
        r = _draft(client, wrong, _first(session))
        assert r.status_code == 400
        assert r.json() == {"code": "not_exam"}


def test_respond_on_writing_exam_is_refused(client):
    _set()
    session = _session(client)
    r = client.post(
        f"/api/exam-prep/sessions/{session.id}/respond/",
        {"exercise_id": _first(session), "question_index": 0, "answer": "Bonjour"},
        format="json",
    )
    assert r.status_code == 400
    assert r.json() == {"code": "use_draft"}
    assert not ExamResponse.objects.exists()


def _ee_hub(client):
    return next(s for s in client.get(HUB).json()["sections"] if s["code"] == "EE")


def test_hub_offers_writing_exam(client):
    ee = _ee_hub(client)
    assert ee["exam_short_available"] is False
    assert ee["exam_mode"] == {
        "full_seconds": 3600,
        "tasks": [
            {"task_number": 1, "word_min": 60, "word_max": 120, "seconds": 900},
            {"task_number": 2, "word_min": 120, "word_max": 150, "seconds": 1200},
            {"task_number": 3, "word_min": 120, "word_max": 180, "seconds": 1500},
        ],
    }
    _set("tcf-ee-002", checked=False)
    assert _ee_hub(client)["exam_short_available"] is False
    _set()
    ee = _ee_hub(client)
    assert ee["exam_short_available"] is True
    assert ee["exercise_count"] == 0
    assert ee["unfinished_exam"] is None

    session = _session(client)
    assert _ee_hub(client)["unfinished_exam"]["session_id"] == session.id

    english = APIClient()
    english.force_authenticate(UserFactory(target_language="en"))
    assert _ee_hub(english)["exam_short_available"] is False


def test_start_writing_closes_unfinished_writing_exam_only_after_success(client):
    rows = _set()
    old = _session(client, timed=False)
    ExamExercise.objects.update(checked=False)
    assert _start(client).status_code == 404
    old.refresh_from_db()
    assert old.completed_at is None

    ExamExercise.objects.filter(pk__in=[r.pk for r in rows]).update(checked=True)
    new = _session(client, "exam_short", task_number=1)
    old.refresh_from_db()
    assert old.completed_at is not None
    # Nothing written: scored 0 at once, with no level and no response, so not taken.
    assert (old.score, old.cefr_level, old.max_score) == (0, "", 20)
    assert not old.responses.exists()
    assert old.closed_by_learner is False
    assert new.completed_at is None
