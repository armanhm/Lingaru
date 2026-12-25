"""The compass: right answers in practice over 30 days, and nothing that would distort it."""

import pytest

from apps.core.dashboard.compass import load_compass
from apps.core.models import Attempt

from .dashboard_histories import (
    TODAY,
    ago,
    answers,
    at,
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


# ---------------------------------------------------------------- the same question again


def _again(user, n=10, *, first=0, then=10, day=TODAY, **kw):
    """`n` questions answered twice on a day: `first` right at the first go, `then` after."""
    for right, hour in ((first, 9), (then, 10)):
        for i in range(n):
            created_at = kw.get("created_at") or at(day, hour)
            fields = {"prompt": f"Q{i}", "expected_answer": "oui", **kw, "created_at": created_at}
            answers(user, day, right=int(i < right), **fields)


def test_answering_again_after_seeing_the_answers_raises_nothing():
    user = learner()
    _again(user, first=4, then=10)
    assert compass(user)["structures"] == (0.4, 10)


def test_again_in_another_kind_of_practice_is_still_again():
    user = learner()
    answers(user, TODAY, 10, right=0, prompt="Q", source="core_session", created_at=at(TODAY, 8))
    answers(user, TODAY, 1, prompt="Q", source="core_review", created_at=at(TODAY, 9))
    assert compass(user)["structures"] == (None, 1)
    assert Attempt.objects.count() == 11


def test_answers_saved_at_the_same_moment_keep_the_first():
    user = learner()
    _again(user, first=0, then=10, created_at=at(TODAY))
    assert compass(user)["structures"] == (0.0, 10)


def test_again_after_a_first_answer_with_help_does_not_count():
    user = learner()
    answers(user, TODAY, prompt="Q", helped=True, created_at=at(TODAY, 8))
    answers(user, TODAY, prompt="Q", created_at=at(TODAY, 9))
    assert compass(user)["structures"] == (None, 0)


def test_the_same_question_on_another_session_day_counts():
    user = learner()
    # 23:00, then 00:30 (the same session day), then 03:00 (the next one).
    answers(user, ago(1), right=0, prompt="Q", created_at=at(ago(1), 23))
    answers(user, ago(1), prompt="Q", created_at=at(TODAY, 0).replace(minute=30))
    answers(user, TODAY, prompt="Q", created_at=at(TODAY, 3))
    assert compass(user)["structures"] == (None, 2)


def test_one_wording_for_several_questions_is_not_the_same_question():
    user = learner()
    for i in range(12):
        answers(user, TODAY, prompt="Quel mot entends-tu ?", expected_answer=f"mot {i}")
    assert compass(user)["structures"] == (1.0, 12)


def test_every_text_counts_even_on_the_same_question():
    user = learner()
    for hour, score in ((8, 0.4), (9, 0.6), (10, 0.8)):
        answers(
            user,
            TODAY,
            prompt="Ta ville",
            source="core_write",
            skill="writing",
            score=score,
            created_at=at(TODAY, hour),
        )
    assert compass(user)["writing"] == (0.6, 3)


@pytest.mark.parametrize(
    ("right", "value"), [(300, 1.0), (299, 0.99), (150, 0.5), (1, 0.01), (0, 0.0)]
)
def test_100_and_0_percent_only_when_every_answer_was(right, value):
    user = learner()
    answers(user, TODAY, 300, right=right)
    assert compass(user)["structures"] == (value, 300)


def test_one_query_whatever_the_number_of_answers(django_assert_num_queries):
    user = learner()
    answers(user, TODAY, 300, right=150)
    with django_assert_num_queries(1):
        assert compass(user)["structures"] == (0.5, 300)
