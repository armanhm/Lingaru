import pytest
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction

from apps.core.models import Attempt, MapPoint


@pytest.fixture
def user(db):
    return get_user_model().objects.create_user(
        username="core_u", email="core_u@example.com", password="pw12345!x"
    )


@pytest.mark.django_db
def test_map_point_key_is_unique():
    MapPoint.objects.create(kind="word", key="word:maison", label_fr="maison")
    with pytest.raises(IntegrityError), transaction.atomic():
        MapPoint.objects.create(kind="word", key="word:maison", label_fr="maison")


@pytest.mark.django_db
def test_attempt_source_ref_unique_per_source(user):
    Attempt.objects.create(
        user=user, source="lesson_quiz", source_ref="quiz_answer:1", skill="reading"
    )
    with pytest.raises(IntegrityError), transaction.atomic():
        Attempt.objects.create(
            user=user, source="lesson_quiz", source_ref="quiz_answer:1", skill="reading"
        )
    Attempt.objects.create(
        user=user, source="exam", source_ref="quiz_answer:1", skill="reading"
    )


@pytest.mark.django_db
def test_attempt_defaults(user):
    a = Attempt.objects.create(
        user=user, source="flashcard", source_ref="x:1", skill="structures"
    )
    assert a.is_correct is None
    assert a.score is None
    assert a.created_at is not None
