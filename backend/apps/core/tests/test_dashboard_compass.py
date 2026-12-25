"""The compass: right answers in practice over 30 days, and nothing that would distort it."""

import pytest

from apps.core.dashboard.compass import load_compass
from apps.core.models import Attempt

from .dashboard_histories import (
    TODAY,
    ago,
    answers,
    exam,
    five_months,
    learner,
    marks,
    none,
    quiet_year,
    three_days,
)

pytestmark = pytest.mark.django_db


def compass(user):
    return {c["skill"]: (c["value"], c["answers"]) for c in load_compass(user, TODAY)}


def test_every_skill_is_listed_before_any_answer():
    assert load_compass(none(), TODAY) == [
        {"skill": "listening", "value": None, "answers": 0, "needed": 10},
        {"skill": "reading", "value": None, "answers": 0, "needed": 10},
        {"skill": "writing", "value": None, "answers": 0, "needed": 3},
        {"skill": "speaking", "value": None, "answers": 0, "needed": 3},
        {"skill": "structures", "value": None, "answers": 0, "needed": 10},
    ]


def test_three_days():
    assert compass(three_days()) == {
        "listening": (None, 0),
        "reading": (None, 4),
        "writing": (None, 1),
        "speaking": (None, 0),
        "structures": (0.64, 14),
    }


def test_five_months():
    found = compass(five_months())
    assert found["listening"] == (0.6, 40)
    assert found["reading"] == (0.8, 20)
    assert found["writing"] == (0.6, 8)
    assert found["speaking"] == (None, 2)


def test_a_quiet_year_counts_only_the_last_30_days():
    assert compass(quiet_year())["structures"] == (0.6, 10)


def test_the_window_is_30_session_days():
    user = learner()
    answers(user, ago(29), 10)
    answers(user, ago(30), 10, right=0)
    assert compass(user)["structures"] == (1.0, 10)


@pytest.mark.parametrize(("n", "value"), [(9, None), (10, 1.0)])
def test_a_value_needs_ten_answers(n, value):
    user = learner()
    answers(user, TODAY, n, skill="listening", source="dictation")
    assert compass(user)["listening"] == (value, n)


@pytest.mark.parametrize(("scores", "value"), [((0.5, 0.6), None), ((0.5, 0.6, 0.8), 0.63)])
def test_a_mark_needs_three_texts(scores, value):
    user = learner()
    marks(user, TODAY, *scores, skill="speaking")
    assert compass(user)["speaking"] == (value, len(scores))


@pytest.mark.parametrize(
    "source", ["exam", "flashcard", "pronunciation", "core_chat", "mini_game", "core_write"]
)
def test_sources_that_would_distort_it_are_left_out(source):
    user = learner()
    for skill in ("listening", "reading", "structures"):
        answers(user, TODAY, 12, source=source, skill=skill)
    assert all(found == (None, 0) for found in compass(user).values())


def test_helped_ungraded_and_other_learners_answers_are_left_out():
    user = learner()
    answers(user, TODAY, 12, helped=True)
    answers(learner(), TODAY, 12)
    answers(user, TODAY, 12)
    Attempt.objects.filter(user=user, helped=False).update(is_correct=None)
    assert compass(user)["structures"] == (None, 0)


def test_only_exams_leave_it_empty():
    user = learner()
    exam(user, ago(3))
    assert all(found == (None, 0) for found in compass(user).values())


def test_one_query_whatever_the_number_of_answers(django_assert_num_queries):
    user = learner()
    answers(user, TODAY, 300, right=150)
    with django_assert_num_queries(1):
        assert compass(user)["structures"] == (0.5, 300)
