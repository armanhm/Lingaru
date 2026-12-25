"""Characterisation of SM-2 scheduling at every place that schedules a review.

Flashcards (progress), the learner state (core) and grammar topic mastery all space
reviews with SM-2, with different step rules. These tests pin each one as a learner
sees it today; a change to a number here is a learner-visible change.
"""

from datetime import timedelta
from types import SimpleNamespace

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.learner.state import update_state
from apps.core.models import LearnerPointState, MapPoint
from apps.grammar.models import GrammarMastery
from apps.grammar.scoring import status_for, update_mastery
from apps.progress.models import SRSCard

User = get_user_model()


@pytest.fixture
def learner(db):
    return User.objects.create_user(
        username="spacer",
        email="spacer@example.com",
        password="pw12345!x",
        target_language="fr",
    )


# -- flashcards: POST /api/progress/srs/review/ on a personal card ---------------------


@pytest.mark.django_db
def test_flashcard_review_schedule_on_a_personal_card(learner, monkeypatch):
    card = SRSCard.objects.create(user=learner, word="flâner", meaning="to stroll", language="fr")
    api = APIClient()
    api.force_authenticate(user=learner)
    seen = []
    # One answer a day: only the first of a session day moves the schedule.
    start = timezone.now()
    for day, quality in enumerate((5, 5, 5, 1, 4, 4, 3)):
        before = start + timedelta(days=day)
        monkeypatch.setattr("django.utils.timezone.now", lambda at=before: at)
        response = api.post(
            "/api/progress/srs/review/", {"card_id": card.id, "quality": quality}, format="json"
        )
        assert response.status_code == 200
        card.refresh_from_db()
        assert card.next_review_at - before == timedelta(days=card.interval_days)
        seen.append((card.repetitions, round(card.ease_factor, 4), card.interval_days))
    assert seen == [
        (1, 2.6, 1),
        (2, 2.7, 6),
        # The third step grows by the ease after this review (2.8): round(6 * 2.8) = 17.
        (3, 2.8, 17),
        # A lapse restarts the steps at 1 day and lowers the ease too (2.8 - 0.54).
        (0, 2.26, 1),
        (1, 2.26, 1),
        (2, 2.26, 6),
        (3, 2.12, 13),
    ]
    assert (response.data["french"], response.data["english"]) == ("flâner", "to stroll")
    assert response.data["interval_days"] == 13


# -- learner state: a right answer is quality 4, a wrong one quality 1 -----------------


@pytest.mark.django_db
def test_learner_state_schedule(learner):
    point = MapPoint.objects.create(kind="word", key="word:chat", label_fr="chat")
    at = timezone.now()
    seen = []
    for ok in (True, True, True, False, True):
        update_state(learner, [point], ok, at)
        s = LearnerPointState.objects.get(user=learner, point=point)
        assert s.due_at == at + timedelta(days=s.interval_days)
        seen.append((s.repetitions, round(s.ease, 4), s.interval_days))
    assert seen == [
        (1, 2.5, 1),
        (2, 2.5, 6),
        (3, 2.5, 15),
        (0, 1.96, 1),
        (1, 1.96, 1),
    ]


# -- grammar topic mastery: one step per completed drill session ------------------------


def _mastery():
    return SimpleNamespace(
        mastery_score=0,
        attempts=0,
        correct_count=0,
        interval_days=1.0,
        ease_factor=2.5,
        last_drilled_at=None,
        next_review_at=None,
        save=lambda: None,
    )


def test_grammar_mastery_schedule():
    m = _mastery()
    seen = []
    for correct, total in [
        (5, 5),
        (5, 5),
        (5, 5),
        (1, 5),
        (5, 5),
        (5, 5),
        (1, 2),
        (3, 5),
        (7, 10),
        (9, 10),
    ]:
        update_mastery(m, correct, total)
        assert m.next_review_at - m.last_drilled_at == timedelta(days=m.interval_days)
        assert isinstance(m.interval_days, float)
        seen.append((m.interval_days, round(m.ease_factor, 4), m.mastery_score, m.attempts))
    assert seen == [
        # The first session ever schedules 2 days, not 1.
        (2.0, 2.6, 25, 5),
        (6.0, 2.7, 50, 10),
        # Growth uses the ease before this session (2.7), to one decimal: 6 * 2.7.
        (16.2, 2.8, 75, 15),
        # 1 of 5 is quality 1: back to 1 day, and the ease drops.
        (1.0, 2.26, 68, 20),
        # After a lapse the next good session goes straight to 6 days.
        (6.0, 2.36, 93, 25),
        (14.2, 2.46, 100, 30),
        # 1 of 2 is quality round(2.5) = 2, a lapse (Python rounds half to even).
        (1.0, 2.14, 100, 32),
        # 3 of 5 is quality 3, a pass.
        (6.0, 2.0, 100, 37),
        # 7 of 10 is quality round(3.5) = 4.
        (12.0, 2.0, 100, 47),
        # 9 of 10 is quality round(4.5) = 4, not 5.
        (24.0, 2.0, 100, 57),
    ]


def test_grammar_mastery_ignores_an_empty_session():
    m = _mastery()
    update_mastery(m, 0, 0)
    assert (m.attempts, m.interval_days, m.next_review_at) == (0, 1.0, None)


@pytest.mark.parametrize(
    "score,attempts,status",
    [
        (0, 0, "not_started"),
        (100, 0, "not_started"),
        (80, 10, "mastered"),
        (80, 9, "practiced"),
        (79.9, 50, "practiced"),
        (50, 1, "practiced"),
        (49.9, 1, "learning"),
    ],
)
def test_grammar_status_labels(score, attempts, status):
    mastery = GrammarMastery(mastery_score=score, attempts=attempts)
    assert status_for(mastery) == status
    assert mastery.status == status


def test_grammar_status_without_a_record():
    assert status_for(None) == "not_started"


def test_grammar_mastery_with_more_right_answers_than_items():
    # Drill answers are client-reported and not deduplicated (grammar spec D-4), so a
    # session's score can pass its total: the quality then goes above 5 (here 6).
    m = _mastery()
    update_mastery(m, 6, 5)
    assert (m.interval_days, round(m.ease_factor, 4), m.mastery_score) == (2.0, 2.66, 33)
