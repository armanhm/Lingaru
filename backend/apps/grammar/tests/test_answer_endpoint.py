"""POST /api/grammar/sessions/<id>/answer/: the server decides, and counts an item once."""

from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.core.models import Attempt
from apps.gamification.models import XPTransaction
from apps.grammar.models import (
    GrammarAnswer,
    GrammarCategory,
    GrammarDrillItem,
    GrammarMastery,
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
        "user_answer": "recois",
        "already_answered": False,
        "running_score": 1,
        "correct_answer": "reçois",
        "explanation": "",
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


@pytest.mark.parametrize(
    ("given", "right"),
    [("ai", True), ("j'ai", True), ("j’ai", True), ("allé", False), ("j'", False)],
)
def test_the_wrong_word_may_be_typed_as_it_stands_in_the_sentence(
    user, topic, session, given, right
):
    drill = GrammarDrillItem.objects.create(
        topic=topic,
        type="error_detect",
        prompt="Trouve l'erreur : « Hier, j'ai allé au marché. »",
        correct_answer="ai",
    )
    assert _answer(user, session, drill.id, given).data["correct"] is right


def test_an_item_counts_once(user, topic, session):
    """A retry after a lost reply, or another tab's answer, gets the first verdict back."""
    drill = _typed(topic)
    assert _answer(user, session, drill.id, "reçois").data["running_score"] == 1
    again = _answer(user, session, drill.id, "reçois")
    assert (again.data["correct"], again.data["running_score"]) == (True, 1)
    other = _answer(user, session, drill.id, "recevais")
    assert (other.data["correct"], other.data["running_score"]) == (True, 1)
    assert (other.data["user_answer"], other.data["already_answered"]) == ("reçois", True)
    session.refresh_from_db()
    assert session.score == 1
    assert GrammarAnswer.objects.count() == 1
    assert Attempt.objects.count() == 1


def test_an_unknown_item_is_not_found_and_records_nothing(user, session):
    response = _answer(user, session, 99999, "ai")
    assert (response.status_code, response.data["code"]) == (404, "item_gone")
    assert not GrammarAnswer.objects.exists()
    assert not Attempt.objects.exists()


def test_a_blank_answer_is_wrong(user, topic, session):
    response = _answer(user, session, _typed(topic).id, "")
    assert response.status_code == 200
    assert response.data["correct"] is False


def _complete(user, session_id):
    client = APIClient()
    client.force_authenticate(user=user)
    return client.post(f"/api/grammar/sessions/{session_id}/complete/", format="json")


def test_a_session_that_is_over_says_so_by_code(user, topic, session):
    """The page ends the drill on these two codes only."""
    drill = _typed(topic)
    _complete(user, session.id)
    over = _answer(user, session, drill.id, "reçois")
    assert (over.status_code, over.data["code"]) == (400, "session_over")
    session.delete()
    session.id = 99999
    gone = _answer(user, session, drill.id, "reçois")
    assert (gone.status_code, gone.data["code"]) == (404, "session_not_found")


def test_a_drill_with_an_item_gone_can_still_be_completed(user, topic, session):
    kept, gone = _typed(topic), _mcq(topic, "ai", ["ai", "as"])
    gone_id = gone.id
    gone.delete()
    assert _answer(user, session, gone_id, "ai").status_code == 404
    assert _answer(user, session, kept.id, "reçois").data["correct"] is True
    done = _complete(user, session.id)
    assert (done.status_code, done.data["score"], done.data["total"]) == (200, 1, 2)


def _counted_once(user, session):
    mastery = GrammarMastery.objects.get(user=user, topic=session.topic)
    assert (mastery.attempts, mastery.correct_count) == (2, 1)
    assert XPTransaction.objects.filter(user=user).count() == 1


def test_completing_twice_counts_once(user, topic, session):
    _answer(user, session, _typed(topic).id, "reçois")
    first, second = _complete(user, session.id), _complete(user, session.id)
    assert first.status_code == second.status_code == 200
    assert second.data["mastery_after"] == first.data["mastery_after"]
    assert "xp_earned" not in second.data
    _counted_once(user, session)


def test_completing_at_the_same_moment_counts_once(user, topic, session):
    """The other request finishes while this one waits for the row: what it reads once it
    has the lock is a session already completed."""
    _answer(user, session, _typed(topic).id, "reçois")
    lock = GrammarSession.objects.select_for_update
    waited = []

    def wait_for_the_other(*args, **kwargs):
        if not waited:
            waited.append(True)
            assert _complete(user, session.id).status_code == 200
        return lock(*args, **kwargs)

    with patch.object(GrammarSession.objects, "select_for_update", wait_for_the_other):
        response = _complete(user, session.id)
    assert waited
    assert response.status_code == 200
    _counted_once(user, session)
