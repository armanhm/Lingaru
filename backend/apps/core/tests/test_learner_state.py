from datetime import timedelta
from io import StringIO
from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from apps.content.models import Lesson, Question, Topic
from apps.core.attempts import record_attempt
from apps.core.learner.state import current_mistake_weight, rebuild_learner_state
from apps.core.models import LearnerPointState, MapPoint
from apps.practice.models import QuizSession

User = get_user_model()
FIELDS = (
    "attempts",
    "correct",
    "mistake_weight",
    "strength",
    "last_practised_at",
    "last_mistake_at",
    "due_at",
    "repetitions",
    "ease",
    "interval_days",
)


def _user(lang="fr"):
    return User.objects.create_user(
        username=f"ls_{lang}",
        email=f"ls_{lang}@example.com",
        password="pw12345!x",
        target_language=lang,
    )


@pytest.fixture
def fr_user(db):
    return _user("fr")


@pytest.fixture
def point(db):
    return MapPoint.objects.create(kind="word", key="word:chat", label_fr="chat")


def _rec(user, point, ref, ok, at=None):
    return record_attempt(
        user,
        source="flashcard",
        source_ref=ref,
        skill="reading",
        is_correct=ok,
        points=[point],
        created_at=at,
    )


def _rows(user):
    return {
        s.point_id: {f: getattr(s, f) for f in FIELDS}
        for s in LearnerPointState.objects.filter(user=user)
    }


@pytest.mark.django_db
def test_right_answer_updates_strength_and_due(fr_user, point):
    at = timezone.now()
    _rec(fr_user, point, "a", True, at)
    s = LearnerPointState.objects.get()
    assert s.attempts == 1 and s.correct == 1
    assert s.strength == pytest.approx(0.7 * 0.5 + 0.3)
    assert s.repetitions == 1 and s.interval_days == 1
    assert s.due_at == at + timedelta(days=1)
    assert s.last_practised_at == at
    assert s.last_mistake_at is None


@pytest.mark.django_db
def test_mistake_weight_halves_after_14_days(fr_user, point):
    t0 = timezone.now() - timedelta(days=20)
    _rec(fr_user, point, "a", False, t0)
    _rec(fr_user, point, "b", False, t0 + timedelta(days=14))
    s = LearnerPointState.objects.get()
    assert s.mistake_weight == pytest.approx(1.5)
    assert current_mistake_weight(s, s.last_mistake_at) == pytest.approx(1.5)
    assert current_mistake_weight(s, s.last_mistake_at + timedelta(days=14)) == pytest.approx(0.75)


@pytest.mark.django_db
def test_no_mistake_means_zero_weight(point):
    assert current_mistake_weight(LearnerPointState(), timezone.now()) == 0.0


@pytest.mark.django_db
def test_repeated_attempt_does_not_count_twice(fr_user, point):
    _rec(fr_user, point, "a", True)
    _rec(fr_user, point, "a", True)
    _rec(fr_user, point, "a", False)
    assert LearnerPointState.objects.get().attempts == 1


@pytest.mark.django_db
def test_late_grade_updates_state_once(fr_user, point):
    _rec(fr_user, point, "a", None)
    assert LearnerPointState.objects.count() == 0
    _rec(fr_user, point, "a", False)
    _rec(fr_user, point, "a", False)
    s = LearnerPointState.objects.get()
    assert s.attempts == 1 and s.correct == 0
    assert s.mistake_weight == 1


@pytest.mark.django_db
def test_state_error_does_not_fail_the_answer(fr_user):
    topic = Topic.objects.create(name_fr="V", name_en="T", order=1, difficulty_level=1)
    lesson = Lesson.objects.create(topic=topic, type="vocab", title="L", order=1, difficulty=1)
    MapPoint.objects.create(kind="theme", key="theme:v", label_fr="V", topic=topic)
    q1 = Question.objects.create(
        lesson=lesson, type="fill_blank", prompt="a ___", correct_answer="x", difficulty=1
    )
    q2 = Question.objects.create(
        lesson=lesson, type="fill_blank", prompt="b ___", correct_answer="x", difficulty=1
    )
    client = APIClient()
    client.force_authenticate(user=fr_user)

    def answer(q):
        session = QuizSession.objects.create(user=fr_user, lesson=lesson, total_questions=1)
        return client.post(
            f"/api/practice/quiz/{session.id}/answer/",
            {"question_id": q.id, "answer": "y"},
            format="json",
        )

    expected = answer(q1)
    with patch("apps.core.learner.state.update_state", side_effect=RuntimeError("boom")) as patched:
        resp = answer(q2)
    patched.assert_called_once()
    assert resp.status_code == expected.status_code == 200
    assert resp.json() == expected.json()
    from apps.core.models import Attempt

    assert Attempt.objects.count() == 2


@pytest.mark.django_db
def test_english_learner_gets_no_state(point):
    en = _user("en")
    assert _rec(en, point, "a", True) is None
    assert LearnerPointState.objects.count() == 0


@pytest.mark.django_db
def test_rebuild_matches_live_updates(fr_user, point):
    t0 = timezone.now() - timedelta(days=30)
    other = MapPoint.objects.create(kind="grammar", key="grammar:x", label_fr="x")
    for i, ok in enumerate([True, False, True, True, False]):
        _rec(fr_user, point, f"a{i}", ok, t0 + timedelta(days=i * 3))
    _rec(fr_user, other, "g", False, t0 + timedelta(days=2))
    live = _rows(fr_user)
    assert len(live) == 2
    assert rebuild_learner_state() == 2
    assert _rows(fr_user) == live


@pytest.mark.django_db
def test_rebuild_keeps_cooldown(fr_user, point):
    _rec(fr_user, point, "a", True)
    until = timezone.now() + timedelta(days=14)
    LearnerPointState.objects.update(cooldown_until=until)
    call_command("rebuild_learner_state", "--user", fr_user.username, stdout=StringIO())
    s = LearnerPointState.objects.get()
    assert s.cooldown_until == until
    assert s.attempts == 1


@pytest.mark.django_db
def test_rebuild_keeps_cooldown_on_a_point_with_no_attempts(fr_user, point):
    until = timezone.now() + timedelta(days=14)
    LearnerPointState.objects.create(user=fr_user, point=point, cooldown_until=until)
    assert rebuild_learner_state() == 1
    s = LearnerPointState.objects.get()
    assert s.cooldown_until == until
    assert s.attempts == 0


@pytest.mark.django_db
def test_rebuild_commits_each_learner_on_its_own(fr_user, point):
    """One transaction per learner: a failure on the second keeps the first's rebuild."""
    second = User.objects.create_user(
        username="ls_fr2", email="ls_fr2@example.com", password="pw12345!x", target_language="fr"
    )
    _rec(fr_user, point, "a", True)
    _rec(second, point, "b", True)
    LearnerPointState.objects.update(attempts=99)  # stale rows the rebuild will replace
    real = rebuild_learner_state.__globals__["update_state"]

    def fail_for_second(user, *args, **kwargs):
        if user.pk == second.pk:
            raise RuntimeError("boom")
        return real(user, *args, **kwargs)

    with (
        patch("apps.core.learner.state.update_state", side_effect=fail_for_second),
        pytest.raises(RuntimeError),
    ):
        rebuild_learner_state()
    assert LearnerPointState.objects.get(user=fr_user).attempts == 1
    assert LearnerPointState.objects.get(user=second).attempts == 99


@pytest.mark.django_db
def test_many_right_answers_in_a_row_keep_counting(fr_user, point):
    """SM-2 has no limit of its own: the dates would pass the year 9999."""
    t0 = timezone.now() - timedelta(days=60)
    for n in range(40):
        _rec(fr_user, point, f"a{n}", True, t0 + timedelta(days=n))
    live = _rows(fr_user)
    assert live[point.pk]["attempts"] == 40
    rebuild_learner_state(fr_user)
    assert _rows(fr_user) == live
