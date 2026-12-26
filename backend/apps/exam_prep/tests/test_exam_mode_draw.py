import random
from io import StringIO

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command

from apps.exam_prep.exam_mode import (
    LEVEL_ORDER,
    SHORT_TEST_MAX_QUESTIONS,
    draw_short_test,
    short_test_pool,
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
    for i in range(5):
        _ex("A1", 4, order=i)
    exercises, drawn = draw_short_test("CE", "fr")
    assert len(drawn) == 16
    assert len(exercises) == 4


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
    a1 = _ex("A1", 15)
    c2 = _ex("C2", 1)
    small = _ex("A2", 1)
    exercises, drawn = draw_short_test("CE", "fr")
    # C2 first (1), A1 (15) fits exactly to 16, A2 (1) would pass the cap: skipped.
    assert {e.id for e in exercises} == {c2.id, a1.id}
    assert small.id not in {e.id for e in exercises}
    assert len(drawn) == 16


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


def _assert_rules(exercises, drawn, lowest, highest):
    """Each draw: A1 upward, lowest to highest, under the cap, whole exercises, fr CE only."""
    levels = [e.cefr_level for e in exercises]
    assert levels == sorted(levels, key=LEVEL_ORDER.index)
    assert levels[0] == lowest
    assert levels[-1] == highest
    assert len(drawn) <= SHORT_TEST_MAX_QUESTIONS
    assert [(d["exercise_id"], d["question_index"]) for d in drawn] == [
        (e.id, i) for e in exercises for i in range(len(e.content["questions"]))
    ]
    for e in exercises:
        assert (e.section, e.language, e.is_active) == ("CE", "fr", True)


def test_draw_is_shuffled_within_levels_and_keeps_the_rules():
    for level in LEVEL_ORDER:
        for i in range(4):
            _ex(level, 2, order=i)
    _ex("B1", 2, order=9, active=False)
    _ex("B1", 2, order=9, language="en")
    _ex("B1", 2, order=9, section="CO")
    draws = set()
    for seed in range(20):
        exercises, drawn = draw_short_test("CE", "fr", rng=random.Random(seed))
        _assert_rules(exercises, drawn, "A1", "C2")
        draws.add(tuple(e.id for e in exercises))
    assert len(draws) > 1


def test_draw_with_the_same_seed_is_the_same():
    for level in ("A1", "B2"):
        for i in range(5):
            _ex(level, 3, order=i)
    first = draw_short_test("CE", "fr", rng=random.Random(7))
    again = draw_short_test("CE", "fr", rng=random.Random(7))
    assert [e.id for e in first[0]] == [e.id for e in again[0]]
    assert first[1] == again[1]
    _assert_rules(*first, "A1", "B2")


@pytest.mark.parametrize("section,levels", [("CE", 4), ("CO", 5)])
def test_a_short_test_on_the_shipped_exercises_spans_most_levels(section, levels):
    for command in ("seed_exam_exercises", "seed_exam_all_levels"):
        call_command(command, stdout=StringIO())
    pool = short_test_pool(section, "fr")
    for seed in range(300):
        exercises, drawn = draw_short_test(section, "fr", random.Random(seed), pool)
        shown = [e.cefr_level for e in exercises]
        assert len(set(shown)) >= levels, (seed, shown)
        assert (shown[0], shown[-1]) == ("A1", "C2")
        assert len(drawn) <= SHORT_TEST_MAX_QUESTIONS
