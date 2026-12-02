import logging

import pytest
from django.contrib.auth import get_user_model

from apps.core.attempts import new_ref, record_attempt, safe_record_attempt
from apps.core.models import Attempt, MapPoint


@pytest.fixture
def user(db):
    return get_user_model().objects.create_user(
        username="att_u",
        email="att_u@example.com",
        password="pw12345!x",
        target_language="fr",
    )


@pytest.fixture
def point(db):
    return MapPoint.objects.create(kind="word", key="word:maison", label_fr="maison")


def _rec(user, **kw):
    base = dict(
        source="lesson_quiz", source_ref="quiz_answer:1", skill="reading", is_correct=True
    )
    base.update(kw)
    return record_attempt(user, **base)


@pytest.mark.django_db
def test_records_an_attempt_with_points(user, point):
    attempt = _rec(user, points=[point], prompt="p", user_answer="a")
    assert attempt.user == user
    assert list(attempt.points.all()) == [point]
    assert Attempt.objects.count() == 1


@pytest.mark.django_db
def test_same_source_ref_returns_the_same_attempt(user):
    a = _rec(user)
    b = _rec(user)
    assert a.pk == b.pk
    assert Attempt.objects.count() == 1


@pytest.mark.django_db
def test_late_grade_fills_missing_score(user):
    _rec(user, is_correct=None, score=None)
    a = _rec(user, is_correct=True, score=0.8)
    a.refresh_from_db()
    assert a.is_correct is True and a.score == 0.8
    _rec(user, is_correct=False, score=0.1)
    a.refresh_from_db()
    assert a.is_correct is True and a.score == 0.8


@pytest.mark.django_db
def test_existing_attempt_gains_new_points_only(user, point):
    other = MapPoint.objects.create(kind="word", key="word:école", label_fr="école")
    _rec(user, points=[point])
    a = _rec(user, points=[other])
    assert set(a.points.all()) == {point, other}


@pytest.mark.django_db
def test_learner_of_english_is_not_recorded(user):
    user.target_language = "en"
    user.save()
    assert _rec(user) is None
    assert Attempt.objects.count() == 0


@pytest.mark.django_db
def test_score_is_clamped_and_text_is_cut(user):
    a = _rec(user, score=1.7, user_answer="x" * 5000)
    assert a.score == 1.0
    assert len(a.user_answer) == 2000
    b = _rec(user, source_ref="quiz_answer:2", score=-3)
    assert b.score == 0.0


@pytest.mark.django_db
def test_safe_record_swallows_errors_from_points_callable(user, caplog):
    def boom():
        raise RuntimeError("tagging broke")

    with caplog.at_level(logging.ERROR):
        result = safe_record_attempt(
            user,
            source="lesson_quiz",
            source_ref="quiz_answer:9",
            skill="reading",
            is_correct=True,
            points=boom,
        )
    assert result is None
    assert "record_attempt failed" in caplog.text
    assert Attempt.objects.count() == 0


@pytest.mark.django_db
def test_safe_record_resolves_a_points_callable(user, point):
    a = safe_record_attempt(
        user,
        source="lesson_quiz",
        source_ref="quiz_answer:3",
        skill="reading",
        is_correct=True,
        points=lambda: [point],
    )
    assert list(a.points.all()) == [point]


@pytest.mark.django_db
def test_safe_record_uses_module_level_record_attempt(user, monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("db down")

    monkeypatch.setattr("apps.core.attempts.record_attempt", boom)
    assert (
        safe_record_attempt(
            user, source="exam", source_ref="x:1", skill="reading", is_correct=True
        )
        is None
    )


@pytest.mark.django_db
def test_safe_record_does_not_break_surrounding_transaction(user, monkeypatch):
    from django.db import transaction

    def db_error(u, **kw):
        for _ in range(2):  # second create violates the unique constraint
            Attempt.objects.create(
                user=u, source="exam", source_ref="dup:1", skill="reading"
            )

    monkeypatch.setattr("apps.core.attempts.record_attempt", db_error)
    with transaction.atomic():
        result = safe_record_attempt(
            user, source="exam", source_ref="dup:1", skill="reading", is_correct=True
        )
        assert result is None
        assert Attempt.objects.count() == 0  # outer transaction still usable


def test_new_ref_has_prefix_and_is_unique():
    a, b = new_ref("exam"), new_ref("exam")
    assert a.startswith("exam:") and a != b
