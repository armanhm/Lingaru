import datetime

import pytest
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction

from apps.core.attempts import record_attempt
from apps.core.models import Attempt, DailySession, PracticeAnswer


@pytest.fixture
def user(db):
    return get_user_model().objects.create_user(
        username="prac_u",
        email="prac_u@example.com",
        password="pw12345!x",
        target_language="fr",
    )


@pytest.fixture
def session(user):
    return DailySession.objects.create(user=user, date=datetime.date(2026, 12, 4), status="full")


def test_practice_answer_unique_per_item(session, user):
    PracticeAnswer.objects.create(user=user, session=session, item_id="w1", kind="write")
    with pytest.raises(IntegrityError), transaction.atomic():
        PracticeAnswer.objects.create(user=user, session=session, item_id="w1", kind="write")
    PracticeAnswer.objects.create(user=user, session=session, item_id="s1", kind="speak")
    assert session.practice_answers.count() == 2


def test_practice_answer_defaults(session, user):
    row = PracticeAnswer.objects.create(user=user, session=session, item_id="w1", kind="write")
    assert row.status == "pending"
    assert row.result == {}
    assert row.tries == 0
    assert row.marked_at is None


def test_session_practice_defaults_empty(session):
    assert session.practice == []


def test_attempt_level_defaults_blank(user):
    attempt = record_attempt(
        user, source="lesson_quiz", source_ref="q:1", skill="reading", is_correct=True
    )
    assert attempt.level == ""


@pytest.mark.parametrize(
    ("source", "skill"), [("core_write", "writing"), ("core_speak", "speaking")]
)
def test_new_sources_accepted(user, source, skill):
    attempt = record_attempt(
        user, source=source, source_ref=f"{source}:1", skill=skill, is_correct=None
    )
    assert isinstance(attempt, Attempt)
    assert attempt.source == source
    assert source in dict(Attempt.SOURCE_CHOICES)
    attempt.full_clean()
