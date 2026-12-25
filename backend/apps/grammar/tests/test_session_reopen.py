"""GET /api/grammar/sessions/<id>/: a drill opened again from its link."""

import pytest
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
from tests.factories import UserFactory

pytestmark = pytest.mark.django_db

WORDS = ["ai", "as", "a", "avons"]


@pytest.fixture
def user():
    return UserFactory(target_language="fr")


@pytest.fixture
def client(user):
    return _client(user)


@pytest.fixture
def topic():
    category = GrammarCategory.objects.create(name="Verbes", slug="verbes")
    topic = GrammarTopic.objects.create(
        category=category, title="Avoir", slug="avoir", explanation="x", cefr_level="A1"
    )
    for i in range(6):
        _mcq(topic, i)
    return topic


def _client(user):
    api = APIClient()
    api.force_authenticate(user)
    return api


def _mcq(topic, i):
    return GrammarDrillItem.objects.create(
        topic=topic,
        type="mcq",
        prompt=f"Q{i}",
        correct_answer="ai",
        options=WORDS,
        explanation=f"Parce que {i}",
    )


def _start(client, topic):
    data = {"topic_id": topic.id, "mode": "drill"}
    response = client.post("/api/grammar/sessions/start/", data, format="json")
    assert response.status_code == 201, response.data
    return response.json()


def _get(client, session_id):
    return client.get(f"/api/grammar/sessions/{session_id}/")


def _answer(client, session_id, item, given="ai"):
    return client.post(
        f"/api/grammar/sessions/{session_id}/answer/",
        {"drill_item_id": item["id"], "user_answer": given},
        format="json",
    )


def _complete(client, session_id):
    return client.post(f"/api/grammar/sessions/{session_id}/complete/")


def _shown(body):
    return [(i["id"], i["prompt"], i["options"]) for i in body["items"]]


def test_the_same_questions_and_choices_in_the_same_order(client, topic):
    started = _start(client, topic)
    for _ in range(2):
        body = _get(client, started["session_id"]).json()
        assert _shown(body) == _shown(started)
    assert body["session_id"] == started["session_id"]
    assert body["mode"] == "drill"
    assert body["topic"] == {
        "id": topic.id,
        "title": "Avoir",
        "slug": "avoir",
        "cefr_level": "A1",
    }
    assert (body["completed"], body["position"], body["score"]) == (False, 0, 0)


def test_an_open_question_gives_nothing_away(client, topic):
    started = _start(client, topic)
    _answer(client, started["session_id"], started["items"][0])
    answered, *rest = _get(client, started["session_id"]).json()["items"]
    assert answered["answer"] is not None
    for item in rest:
        assert set(item) == {"id", "type", "prompt", "options", "difficulty", "answer"}
        assert item["answer"] is None
        assert set(item) - {"answer"} <= set(started["items"][0])


def test_answered_questions_come_with_their_result(client, topic):
    started = _start(client, topic)
    first, second = started["items"][:2]
    _answer(client, started["session_id"], first, "ai")
    _answer(client, started["session_id"], second, "as")
    body = _get(client, started["session_id"]).json()
    assert body["items"][0]["answer"] == {
        "user_answer": "ai",
        "correct": True,
        "correct_answer": "ai",
        "explanation": first["explanation"],
    }
    assert body["items"][1]["answer"]["correct"] is False
    assert (body["position"], body["score"]) == (2, 1)


def test_all_answered_has_nowhere_to_go_on(client, topic):
    started = _start(client, topic)
    for item in started["items"]:
        _answer(client, started["session_id"], item)
    body = _get(client, started["session_id"]).json()
    assert (body["completed"], body["position"]) == (False, None)


def test_a_finished_drill_gives_its_result_only(client, topic):
    started = _start(client, topic)
    _answer(client, started["session_id"], started["items"][0])
    result = _complete(client, started["session_id"]).json()
    result.pop("xp_earned")
    body = _get(client, started["session_id"]).json()
    assert body["completed"] is True
    assert "items" not in body
    assert body["topic"]["slug"] == "avoir"
    assert body["result"] == result


def test_somebody_else_s_drill_answers_as_an_unknown_one(client, topic):
    started = _start(client, topic)
    other = _client(UserFactory(target_language="fr"))
    theirs, unknown = _get(other, started["session_id"]), _get(other, 999999)
    assert theirs.status_code == unknown.status_code == 404
    assert theirs.json() == unknown.json()
    assert APIClient().get(f"/api/grammar/sessions/{started['session_id']}/").status_code == 401


def test_a_drill_from_before_says_it_cannot_be_rebuilt(client, user, topic):
    session = GrammarSession.objects.create(user=user, topic=topic, total=2)
    assert session.items is None
    response = _get(client, session.id)
    assert response.status_code == 410
    assert response.json() == {
        "code": "not_resumable",
        "mode": "drill",
        "topic": {"id": topic.id, "title": "Avoir", "slug": "avoir", "cefr_level": "A1"},
    }
    # A finished one still has its result.
    _complete(client, session.id)
    assert _get(client, session.id).json()["completed"] is True


def test_a_question_removed_since_is_left_out(client, topic):
    started = _start(client, topic)
    gone, kept = started["items"][0], started["items"][1:]
    GrammarDrillItem.objects.filter(pk=gone["id"]).delete()
    body = _get(client, started["session_id"]).json()
    assert [i["id"] for i in body["items"]] == [i["id"] for i in kept]
    GrammarDrillItem.objects.all().delete()
    assert _get(client, started["session_id"]).status_code == 410


def test_an_answered_question_removed_since_counts_neither_way(client, topic):
    started = _start(client, topic)
    _answer(client, started["session_id"], started["items"][0])
    _answer(client, started["session_id"], started["items"][1])
    GrammarDrillItem.objects.filter(pk=started["items"][0]["id"]).delete()
    body = _get(client, started["session_id"]).json()
    assert (body["position"], body["score"], len(body["items"])) == (1, 1, 5)
    result = _complete(client, started["session_id"]).json()
    assert (result["score"], result["total"], result["accuracy"]) == (1, 5, 20)


def test_the_total_is_of_the_questions_still_there(client, user, topic):
    started = _start(client, topic)
    *answered, gone = started["items"]
    for item in answered:
        _answer(client, started["session_id"], item)
    GrammarDrillItem.objects.filter(pk=gone["id"]).delete()
    result = _complete(client, started["session_id"]).json()
    assert (result["score"], result["total"], result["accuracy"]) == (5, 5, 100)
    # All right: the bonus too.
    assert result["xp_earned"] == 25
    assert GrammarMastery.objects.get(user=user).attempts == 5


def test_with_no_question_left_there_is_nothing_to_finish(client, user, topic):
    started = _start(client, topic)
    _answer(client, started["session_id"], started["items"][0])
    GrammarDrillItem.objects.all().delete()
    response = _complete(client, started["session_id"])
    assert (response.status_code, response.json()) == (
        410,
        _get(client, started["session_id"]).json(),
    )
    assert response.json()["code"] == "not_resumable"
    assert GrammarSession.objects.get().completed_at is None
    assert not XPTransaction.objects.filter(user=user).exists()


def test_a_repeat_gives_the_first_answer_s_verdict_and_says_so(client, topic):
    started = _start(client, topic)
    first, second = started["items"][:2]
    reply = _answer(client, started["session_id"], first, "ai").json()
    assert (reply["correct"], reply["user_answer"], reply["already_answered"]) == (
        True,
        "ai",
        False,
    )
    again = _answer(client, started["session_id"], first, "as").json()
    assert again == {**reply, "already_answered": True}
    _answer(client, started["session_id"], second, "as")
    again = _answer(client, started["session_id"], second, "ai").json()
    assert (again["correct"], again["user_answer"], again["running_score"]) == (False, "as", 1)


def test_a_repeat_keeps_the_first_answer_s_spelling_line(client, topic):
    item = GrammarDrillItem.objects.create(
        topic=topic, type="fill_blank", prompt="Je ___ un colis.", correct_answer="reçois"
    )
    started = _start(client, topic)
    first = _answer(client, started["session_id"], {"id": item.id}, "recois").json()
    assert first["spelling"] == "reçois"
    again = _answer(client, started["session_id"], {"id": item.id}, "rien").json()
    assert (again["correct"], again["spelling"]) == (True, "reçois")


def test_a_question_changed_since_is_shown_as_it_is_now(client, topic):
    started = _start(client, topic)
    first = started["items"][0]
    GrammarDrillItem.objects.filter(pk=first["id"]).update(
        prompt="Nouveau", options=["ai", "ont", "a"], correct_answer="ont"
    )
    item = _get(client, started["session_id"]).json()["items"][0]
    assert item["prompt"] == "Nouveau"
    kept = [o for o in first["options"] if o in ("ai", "a")]
    assert item["options"] == [*kept, "ont"]


def test_a_diagnostic_can_be_reopened(client, topic):
    started = client.post(
        "/api/grammar/sessions/start/", {"mode": "diagnostic"}, format="json"
    ).json()
    body = _get(client, started["session_id"]).json()
    assert body["topic"] is None
    assert _shown(body) == _shown(started)


def test_the_answer_s_reply_holds_what_the_page_shows(client, topic):
    started = _start(client, topic)
    reply = _answer(client, started["session_id"], started["items"][0], "as").json()
    assert reply["correct_answer"] == "ai"
    assert reply["explanation"] == started["items"][0]["explanation"]


def test_a_question_of_another_drill_is_not_taken(client, topic):
    started = _start(client, topic)
    late = _mcq(topic, 99)
    reply = _answer(client, started["session_id"], {"id": late.id})
    assert (reply.status_code, reply.json()["code"]) == (404, "item_gone")
    assert not GrammarAnswer.objects.exists()


def test_two_tabs_count_once(client, user, topic):
    started = _start(client, topic)
    for item in started["items"]:
        for _ in range(2):
            assert _answer(client, started["session_id"], item).status_code == 200
    first, second = (_complete(client, started["session_id"]).json() for _ in range(2))
    assert first["score"] == second["score"] == 6
    assert GrammarAnswer.objects.count() == Attempt.objects.count() == 6
    assert XPTransaction.objects.filter(user=user).count() == 1
    assert GrammarMastery.objects.get(user=user).attempts == 6


@pytest.mark.parametrize("answered", [0, 6])
def test_reading_a_drill_is_three_queries(client, topic, answered, django_assert_num_queries):
    started = _start(client, topic)
    for item in started["items"][:answered]:
        _answer(client, started["session_id"], item)
    with django_assert_num_queries(3):
        assert _get(client, started["session_id"]).status_code == 200


def test_reading_a_finished_drill_is_two_queries(client, topic, django_assert_num_queries):
    started = _start(client, topic)
    _complete(client, started["session_id"])
    with django_assert_num_queries(2):
        assert _get(client, started["session_id"]).status_code == 200


def test_an_english_drill_is_not_in_the_french_statistics(topic):
    user = UserFactory(target_language="en")
    client = _client(user)
    GrammarTopic.objects.update(language="en")
    GrammarDrillItem.objects.update(language="en")
    started = _start(client, topic)
    user.target_language = "fr"
    user.save()
    assert _answer(client, started["session_id"], started["items"][0]).status_code == 200
    assert GrammarAnswer.objects.count() == 1
    assert not Attempt.objects.exists()


def test_the_same_answer_again_is_no_second_answer(client, topic):
    """A retry after a lost reply: the verdict comes, and there is nothing to explain."""
    started = _start(client, topic)
    first = _answer(client, started["session_id"], started["items"][0], "as").json()
    assert _answer(client, started["session_id"], started["items"][0], "as").json() == first
    assert first["already_answered"] is False
    assert GrammarAnswer.objects.count() == 1
