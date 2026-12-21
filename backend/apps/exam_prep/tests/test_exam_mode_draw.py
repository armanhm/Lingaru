import pytest
from django.contrib.auth import get_user_model

from apps.exam_prep.exam_mode import (
    LEVEL_ORDER,
    SHORT_TEST_MAX_QUESTIONS,
    draw_short_test,
    time_for,
)
from apps.exam_prep.models import ExamExercise, ExamSession

pytestmark = pytest.mark.django_db


def _ex(level, nq, order=0, section="CE", language="fr", active=True):
    return ExamExercise.objects.create(
        section=section,
        cefr_level=level,
        title=f"{level}-{order}",
        order=order,
        language=language,
        is_active=active,
        content={"questions": [{"prompt": f"q{i}"} for i in range(nq)]},
    )


def test_draw_orders_by_level_then_order():
    b1 = _ex("B1", 2, order=0)
    a1 = _ex("A1", 2, order=5)
    a2 = _ex("A2", 2, order=1)
    _, drawn = draw_short_test("CE", "fr")
    assert [d["exercise_id"] for d in drawn] == [a1.id] * 2 + [a2.id] * 2 + [b1.id] * 2
    assert [d["question_index"] for d in drawn] == [0, 1, 0, 1, 0, 1]


def test_draw_never_splits_an_exercise():
    for i in range(4):
        _ex("A1", 4, order=i)
    exercises, drawn = draw_short_test("CE", "fr")
    assert len(drawn) == 12
    assert len(exercises) == 3


def test_draw_takes_one_exercise_even_if_large():
    _ex("A1", 20)
    _, drawn = draw_short_test("CE", "fr")
    assert len(drawn) == 20


def test_draw_skips_inactive_and_other_language():
    ok = _ex("A1", 2)
    _ex("A1", 2, active=False)
    _ex("A1", 2, language="en")
    exercises, _ = draw_short_test("CE", "fr")
    assert [e.id for e in exercises] == [ok.id]


def test_draw_spans_a1_to_c2_on_seed_like_data():
    for level in LEVEL_ORDER:
        for i in range(3):
            _ex(level, 3, order=i)
    exercises, drawn = draw_short_test("CE", "fr")
    assert len(drawn) <= SHORT_TEST_MAX_QUESTIONS
    levels = [e.cefr_level for e in exercises]
    assert levels[0] == "A1"
    assert levels[-1] == "C2"
    assert levels == sorted(levels, key=LEVEL_ORDER.index)


def test_draw_skips_an_exercise_that_would_pass_the_cap_and_goes_on():
    a1 = _ex("A1", 14)
    c2 = _ex("C2", 1)
    small = _ex("A2", 1)
    exercises, drawn = draw_short_test("CE", "fr")
    # C2 first (1), A1 (14) fits exactly to 15, A2 (1) would pass the cap: skipped.
    assert {e.id for e in exercises} == {c2.id, a1.id}
    assert small.id not in {e.id for e in exercises}
    assert len(drawn) == 15


def test_draw_ignores_exercises_without_questions():
    a1 = _ex("A1", 2)
    _ex("C2", 0)
    b1 = _ex("B1", 2)
    exercises, drawn = draw_short_test("CE", "fr")
    assert [e.id for e in exercises] == [a1.id, b1.id]
    assert len(drawn) == 4


def test_draw_all_exercises_empty():
    _ex("A1", 0)
    _ex("C2", 0)
    assert draw_short_test("CE", "fr") == ([], [])


def test_draw_empty():
    assert draw_short_test("CE", "fr") == ([], [])


def test_time_for():
    assert time_for("CE", [{}] * 10) == 900
    assert time_for("CO", [{}] * 10) == 600


def test_session_defaults():
    user = get_user_model().objects.create_user(
        username="u", email="u@x.com", password="p", target_language="fr"
    )
    s = ExamSession.objects.create(user=user, section="CE", cefr_level="A1")
    assert s.kind == "practice"
    assert s.drawn == []
    assert s.position == 0
    assert s.deadline_at is None
    assert s.is_exam is False
    s.kind = "exam_short"
    assert s.is_exam is True
