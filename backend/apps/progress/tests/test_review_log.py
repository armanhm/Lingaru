"""A review counts once per card and day, is kept in the log, and can be undone."""

from datetime import datetime, timedelta, timezone

import pytest
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from rest_framework.test import APIClient

from apps.content.models import Lesson, Topic, Vocabulary
from apps.core import activity
from apps.core.models import Attempt, LearnerPointState, MapPoint
from apps.gamification.models import UserStats, XPTransaction
from apps.progress.models import ReviewLog, SRSCard

pytestmark = pytest.mark.django_db

User = get_user_model()
REVIEW = "/api/progress/srs/review/"
UNDO = "/api/progress/srs/undo/"
STATE = (
    "ease_factor",
    "interval_days",
    "repetitions",
    "last_quality",
    "next_review_at",
    "last_reviewed_at",
)


class Clock:
    def __init__(self):
        self.now = datetime(2026, 3, 10, 21, 0, tzinfo=timezone.utc)


@pytest.fixture
def clock(monkeypatch):
    clock = Clock()
    monkeypatch.setattr("django.utils.timezone.now", lambda: clock.now)
    return clock


@pytest.fixture
def user(clock):
    return User.objects.create_user(
        username="camille", email="c@example.com", password="pw12345!x", timezone="UTC"
    )


@pytest.fixture
def api(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def card(user, clock):
    topic = Topic.objects.create(name_fr="T", name_en="T", order=1, difficulty_level=1)
    lesson = Lesson.objects.create(topic=topic, type="vocab", title="L", order=1, difficulty=1)
    word = Vocabulary.objects.create(lesson=lesson, french="la pomme", english="apple")
    MapPoint.objects.create(kind="word", key="word:pomme", label_fr="la pomme")
    return SRSCard.objects.create(user=user, vocabulary=word)


def _rate(api, card, **body):
    response = api.post(REVIEW, {"card_id": card.pk, **body}, format="json")
    assert response.status_code == 200, response.data
    card.refresh_from_db()
    return response.data


def _undo(api, card):
    response = api.post(UNDO, {"card_id": card.pk}, format="json")
    card.refresh_from_db()
    return response


def _state(card):
    return tuple(getattr(card, name) for name in STATE)


def test_a_review_is_logged_with_the_state_before(api, user, card, clock):
    due_since = card.next_review_at

    _rate(api, card, rating="hard")

    log = ReviewLog.objects.get()
    assert (log.card, log.user, log.rating, log.counted) == (card, user, "hard", True)
    assert log.reviewed_at == clock.now
    assert str(log.day) == "2026-03-10"
    assert log.predicted is None
    assert log.before == {
        "ease_factor": 2.5,
        "interval_days": 0,
        "repetitions": 0,
        "last_quality": 0,
        "next_review_at": due_since.isoformat(),
        "last_reviewed_at": None,
    }
    assert card.last_reviewed_at == clock.now
    assert card.next_review_at == clock.now + timedelta(days=1)


@pytest.mark.parametrize(
    ("quality", "rating"),
    [(0, "again"), (1, "again"), (2, "again"), (3, "hard"), (4, "good"), (5, "good")],
)
def test_an_old_page_sends_a_quality(api, card, quality, rating):
    _rate(api, card, quality=quality)

    assert ReviewLog.objects.get().rating == rating
    assert card.last_quality == quality


@pytest.mark.parametrize(("rating", "quality"), [("again", 1), ("hard", 3), ("good", 5)])
def test_the_three_buttons_schedule_as_they_did(api, card, rating, quality):
    _rate(api, card, rating=rating)
    by_rating = _state(card)
    assert _undo(api, card).status_code == 200
    _rate(api, card, quality=quality)

    assert _state(card) == by_rating


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"rating": "easy"},
        {"rating": ""},
        {"quality": 6},
        {"quality": -1},
        {"rating": "good", "quality": 1},
        {"rating": "good", "ref": "x" * 65},
    ],
)
def test_a_review_without_one_clear_answer_is_refused(api, card, body):
    response = api.post(REVIEW, {"card_id": card.pk, **body}, format="json")
    assert response.status_code == 400
    assert not ReviewLog.objects.exists()


def test_only_the_first_answer_of_the_day_moves_the_card(api, user, card, clock):
    _rate(api, card, rating="again")
    first = _state(card)

    clock.now += timedelta(hours=4)  # past midnight, the same session day
    data = _rate(api, card, rating="good")

    assert _state(card) == first
    assert data["interval_days"] == 1
    assert list(ReviewLog.objects.order_by("pk").values_list("rating", "counted")) == [
        ("again", True),
        ("good", False),
    ]
    assert XPTransaction.objects.filter(user=user, activity_type="srs_review").count() == 1
    assert Attempt.objects.filter(user=user, source="flashcard").count() == 1

    clock.now += timedelta(hours=3)  # 04:00: the next day
    _rate(api, card, rating="good")
    assert ReviewLog.objects.filter(counted=True).count() == 2
    assert XPTransaction.objects.filter(user=user, activity_type="srs_review").count() == 2


def test_the_database_keeps_one_counted_review_per_card_and_day(api, user, card):
    _rate(api, card, rating="good")
    log = ReviewLog.objects.get()
    log.pk = None
    with pytest.raises(IntegrityError), transaction.atomic():
        log.save(force_insert=True)


def test_an_answer_sent_again_with_its_ref_is_the_same_answer(api, user, card, clock):
    _rate(api, card, rating="good", ref="abc-1")
    first = _state(card)
    clock.now += timedelta(days=2)  # an offline copy, sent much later
    _rate(api, card, rating="good", ref="abc-1")

    assert _state(card) == first
    assert ReviewLog.objects.count() == 1
    assert XPTransaction.objects.filter(user=user).count() == 1
    assert str(UserStats.objects.get(user=user).last_active_date) == "2026-03-10"


def test_undo_takes_the_card_back(api, user, card, clock):
    _rate(api, card, rating="good")
    clock.now += timedelta(days=1)
    before = _state(card)
    _rate(api, card, rating="again")

    response = _undo(api, card)

    assert response.status_code == 200
    assert response.data["id"] == card.pk
    assert _state(card) == before
    assert ReviewLog.objects.count() == 1


def test_undo_takes_back_the_last_answer_only(api, card):
    _rate(api, card, rating="again")
    after_first = _state(card)
    _rate(api, card, rating="good")

    assert _undo(api, card).status_code == 200
    assert _state(card) == after_first
    assert list(ReviewLog.objects.values_list("rating", flat=True)) == ["again"]

    assert _undo(api, card).status_code == 200
    assert card.last_reviewed_at is None
    assert _undo(api, card).status_code == 409


def test_yesterdays_answer_cannot_be_undone(api, card, clock):
    _rate(api, card, rating="good")
    after = _state(card)
    clock.now += timedelta(days=1)

    assert _undo(api, card).status_code == 409
    assert _state(card) == after


def test_undo_is_for_ones_own_cards(card):
    other = User.objects.create_user(username="malik", email="m@example.com", password="x")
    client = APIClient()
    client.force_authenticate(other)

    assert client.post(UNDO, {"card_id": card.pk}, format="json").status_code == 404
    assert client.post(UNDO, {}, format="json").status_code == 400
    assert APIClient().post(UNDO, {"card_id": card.pk}, format="json").status_code == 401


def test_xp_and_the_day_stay_after_an_undo_and_are_given_once(api, user, card, clock):
    _rate(api, card, rating="again")
    _undo(api, card)

    today = clock.now.date()
    assert activity.day_counts(user, today, today) == {today: 1}
    assert UserStats.objects.get(user=user).current_streak == 1

    _rate(api, card, rating="good")
    assert ReviewLog.objects.get().counted is True
    assert UserStats.objects.get(user=user).total_xp == 10


def test_an_undone_answer_leaves_no_mark_on_the_word(api, user, card, clock):
    """A wrong swipe must not make the word a mistake for the daily session."""
    _rate(api, card, rating="good")
    fields = ("attempts", "correct", "strength", "mistake_weight", "last_mistake_at", "due_at")
    known = LearnerPointState.objects.filter(user=user).values_list("point_id", *fields)
    before = list(known)
    clock.now += timedelta(days=1)

    _rate(api, card, rating="again")
    assert list(known.all()) != before
    _undo(api, card)

    assert list(known.all()) == before
    assert Attempt.objects.filter(user=user, source="flashcard").count() == 1


def test_undoing_the_only_answer_forgets_the_word(api, user, card):
    _rate(api, card, rating="again")
    _undo(api, card)

    assert not LearnerPointState.objects.filter(user=user).exists()
    assert not Attempt.objects.filter(user=user).exists()
