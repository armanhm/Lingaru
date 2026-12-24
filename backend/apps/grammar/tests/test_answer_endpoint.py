"""POST /api/grammar/sessions/<id>/answer/: the server decides, and counts an item once."""

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.core.models import Attempt
from apps.grammar.models import (
    GrammarAnswer,
    GrammarCategory,
    GrammarDrillItem,
    GrammarSession,
    GrammarTopic,
)

pytestmark = pytest.mark.django_db


@pytest.fixture
def user():
    return get_user_model().objects.create_user(
        username="ga", email="ga@example.com", password="p", target_language="fr"
    )


@pytest.fixture
def topic():
    category = GrammarCategory.objects.create(name="Verbes", slug="verbes")
    return GrammarTopic.objects.create(category=category, title="T", slug="t", explanation="x")


@pytest.fixture
def session(user, topic):
    return GrammarSession.objects.create(user=user, topic=topic, total=2)


def _answer(user, session, drill_id, given, **extra):
    client = APIClient()
    client.force_authenticate(user=user)
    return client.post(
        f"/api/grammar/sessions/{session.id}/answer/",
        {"drill_item_id": drill_id, "user_answer": given, **extra},
        format="json",
    )


def _mcq(topic, correct, options):
    return GrammarDrillItem.objects.create(
        topic=topic, type="mcq", prompt="m", correct_answer=correct, options=options
    )


def _typed(topic, correct="reçois"):
    return GrammarDrillItem.objects.create(
        topic=topic, type="fill_blank", prompt="Je _____ (recevoir)", correct_answer=correct
    )


def test_the_reply_holds_the_verdict_and_the_running_score(user, topic, session):
    response = _answer(user, session, _typed(topic).id, "recois")
    assert response.status_code == 200
    assert response.data == {
        "ok": True,
        "correct": True,
        "spelling": "reçois",
        "running_score": 1,
    }


def test_the_client_does_not_decide(user, topic, session):
    """A page from before the change still sends its own verdict: it is ignored."""
    response = _answer(user, session, _typed(topic).id, "recevais", is_correct=True)
    assert response.data["correct"] is False
    assert response.data["running_score"] == 0
    assert GrammarAnswer.objects.get().is_correct is False
    assert Attempt.objects.get().is_correct is False


@pytest.mark.parametrize("given,right", [("à", True), ("a", False), ("â", False)])
def test_a_choice_is_exact(user, topic, session, given, right):
    response = _answer(user, session, _mcq(topic, "à", ["a", "à", "â"]).id, given)
    assert response.data["correct"] is right
    assert response.data["spelling"] is None


def test_a_choice_never_passes_for_its_accents(user, topic, session):
    response = _answer(user, session, _mcq(topic, "reçois", ["recois", "reçois"]).id, "recois")
    assert response.data["correct"] is False
    assert response.data["spelling"] is None


def test_an_item_counts_once(user, topic, session):
    """A retry after a lost reply (or a replay after a reload) is checked, not counted."""
    drill = _typed(topic)
    assert _answer(user, session, drill.id, "reçois").data["running_score"] == 1
    again = _answer(user, session, drill.id, "reçois")
    assert (again.data["correct"], again.data["running_score"]) == (True, 1)
    other = _answer(user, session, drill.id, "recevais")
    assert (other.data["correct"], other.data["running_score"]) == (False, 1)
    session.refresh_from_db()
    assert session.score == 1
    assert GrammarAnswer.objects.count() == 1
    assert Attempt.objects.count() == 1


def test_an_unknown_item_is_not_found_and_records_nothing(user, session):
    assert _answer(user, session, 99999, "ai").status_code == 404
    assert not GrammarAnswer.objects.exists()
    assert not Attempt.objects.exists()


def test_a_blank_answer_is_wrong(user, topic, session):
    response = _answer(user, session, _typed(topic).id, "")
    assert response.status_code == 200
    assert response.data["correct"] is False
