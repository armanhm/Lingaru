"""A led grammar session: start, rounds of questions, another point, coming back."""

import threading
from datetime import timedelta
from io import StringIO

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.db import connection
from django.utils import timezone

from apps.agents.coach.sessions import pick_questions, start
from apps.agents.coach.texts import own_explanation
from apps.agents.models import CoachRound, CoachSession
from apps.assistant.blocks import cards_note, drop_card_notes, extract_blocks, grammar_round_block
from apps.assistant.history import build_history
from apps.assistant.models import Conversation, Message
from apps.core.backfill import backfill_attempts
from apps.core.models import Attempt
from apps.grammar.models import GrammarAnswer, GrammarDrillItem, GrammarMastery, GrammarSession
from tests.factories import UserFactory

from .coach_library import attempt, client_of, coach_agent, make_topic

pytestmark = pytest.mark.django_db

URL = "/api/agents/coach/"


@pytest.fixture
def user():
    return UserFactory(proficiency_level="B1")


@pytest.fixture
def api(user):
    coach_agent()
    return client_of(user)


@pytest.fixture
def topic():
    return make_topic("etre", drills=8)


def _start(api, topic, expected=201):
    response = api.post(URL, {"topic": topic and topic.slug}, format="json")
    assert response.status_code == expected, response.data
    return response.json()


def _round(api, body, expected=201):
    response = api.post(f"{URL}{body['conversation_id']}/round/")
    assert response.status_code == expected, response.data
    return response.json()


def _get(api, body):
    response = api.get(f"{URL}{body['conversation_id']}/")
    assert response.status_code == 200
    return response.json()


def _switch(api, body, topic):
    return api.post(f"{URL}{body['conversation_id']}/topic/", {"topic": topic.slug}, format="json")


def _answer(api, body, item, given="ai"):
    response = api.post(
        f"/api/grammar/sessions/{body['round']['session_id']}/answer/",
        {"drill_item_id": item["id"], "user_answer": given},
        format="json",
    )
    assert response.status_code == 200, response.data
    return response.json()


def _finish(api, body, wrong=()):
    """Answer every open question, those at the places `wrong` wrong, and complete."""
    for place, item in enumerate(body["round"]["items"]):
        if item["answer"] is None:
            _answer(api, body, item, "as" if place in wrong else "ai")
    done = api.post(f"/api/grammar/sessions/{body['round']['session_id']}/complete/")
    assert done.status_code == 200
    return _get(api, body)


def _library(level="B1", number=9):
    return [make_topic(f"t{i}", level, order=i, category=f"c{i % 3}") for i in range(number)]


# Which questions


def _answered(user, drill, correct, days_ago):
    session = GrammarSession.objects.create(user=user, topic=drill.topic)
    row = GrammarAnswer.objects.create(session=session, drill_item=drill, is_correct=correct)
    when = timezone.now() - timedelta(days=days_ago)
    GrammarAnswer.objects.filter(pk=row.pk).update(answered_at=when)


def test_five_unseen_questions_easier_ones_first(user, topic):
    picked = pick_questions(user, topic)
    assert [q.prompt for q in picked] == [f"etre {i} ___" for i in range(5)]
    assert len({q.pk for q in picked}) == 5


def test_unseen_then_missed_then_the_oldest(user, topic):
    q = list(topic.drills.order_by("pk"))
    _answered(user, q[0], True, 1)
    _answered(user, q[1], True, 5)
    _answered(user, q[2], False, 2)
    _answered(user, q[3], False, 3)
    _answered(user, q[3], True, 2)  # right since: not a missed one any more
    _answered(user, q[7], True, 15)  # two weeks ago is as good as new
    picked = {d.pk for d in pick_questions(user, topic, 4)}
    assert picked == {q[4].pk, q[5].pk, q[6].pk, q[7].pk}
    assert {d.pk for d in pick_questions(user, topic, 5)} - picked == {q[2].pk}
    assert {d.pk for d in pick_questions(user, topic, 6)} - picked == {q[2].pk, q[1].pk}
    difficulties = [d.difficulty for d in pick_questions(user, topic, 6)]
    assert difficulties == sorted(difficulties)


def test_another_learner_s_answers_do_not_count(user, topic):
    first = topic.drills.order_by("pk").first()
    _answered(UserFactory(), first, True, 1)
    assert pick_questions(user, topic, 1) == [first]


# Start


def test_start_explains_the_point(api, user, topic):
    body = _start(api, topic)
    assert body["topic"] == {
        "id": topic.id,
        "title": "Le point etre",
        "slug": "etre",
        "cefr_level": "B1",
    }
    assert [(m["role"], m["content"]) for m in body["messages"]] == [
        ("assistant", own_explanation(topic))
    ]
    assert body["round"] is None
    assert body["next"] == {"point": None, "others": []}  # no other topic in this library
    conversation = Conversation.objects.get()
    assert (conversation.title, conversation.context) == ("Le point etre", "agent:grammar-coach")


def test_our_own_explanation(topic):
    assert own_explanation(topic) == (
        "Le résumé de etre.\n\n**Formule :** avoir + participe\n\n**Exemples :**\n\n"
        "- J'ai fini. (I finished.)\n- Tu as vu. (You saw.)"
    )
    bare = make_topic("bare", summary="", formula="", examples=[])
    assert own_explanation(bare) == "Le point bare"


def test_start_pressed_twice_is_one_session(api, topic):
    first = _start(api, topic)
    assert _start(api, topic, expected=200) == first
    assert CoachSession.objects.count() == Conversation.objects.count() == 1
    assert Message.objects.count() == 1


def test_start_after_the_round_ended_or_the_day_after_is_a_new_session(api, topic):
    body = _start(api, topic)
    CoachSession.objects.update(created_at=timezone.now() - timedelta(hours=25))
    second = _start(api, topic)
    assert second["conversation_id"] != body["conversation_id"]
    _finish(api, _round(api, second))
    assert _start(api, topic)["conversation_id"] != second["conversation_id"]


def test_what_cannot_be_started(api, topic):
    make_topic("few", drills=4)
    make_topic("english", language="en")
    for slug in ("few", "english", "unknown"):
        assert api.post(URL, {"topic": slug}, format="json").status_code == 404
    for data in ({}, {"topic": ""}, {"topic": ["etre"]}):
        assert api.post(URL, data, format="json").status_code == 400
    assert not Conversation.objects.exists()


def test_the_session_is_in_the_agent_s_list_from_start(api, topic):
    body = _start(api, topic)
    runs = api.get("/api/agents/grammar-coach/runs/").json()
    assert [(r["conversation_id"], r["title"]) for r in runs] == [
        (body["conversation_id"], "Le point etre")
    ]


# Rounds


def test_a_round_has_five_questions_without_their_answers(api, user, topic):
    body = _round(api, _start(api, topic))
    round_ = body["round"]
    assert (round_["completed"], round_["position"], round_["score"]) == (False, 0, 0)
    assert (round_["result"], round_["reasons"], body["next"]) == (None, {}, None)
    assert len(round_["items"]) == 5
    for item in round_["items"]:
        assert set(item) == {"id", "type", "prompt", "options", "difficulty", "answer"}
        assert item["answer"] is None
        assert sorted(item["options"]) == ["a", "ai", "as"]
    assert body["messages"][-1]["blocks"] == [
        {
            "type": "grammar_round",
            "session_id": round_["session_id"],
            "title": "Le point etre",
            "total": 5,
        }
    ]
    session = GrammarSession.objects.get()
    assert (session.user, session.mode, session.total) == (user, "drill", 5)


def test_a_round_asked_for_twice_is_one_round(api, topic):
    first = _round(api, _start(api, topic))
    assert _round(api, first, expected=200) == first
    assert GrammarSession.objects.count() == CoachRound.objects.count() == 1


def test_an_open_round_comes_back_at_its_place(api, topic):
    body = _round(api, _start(api, topic))
    items = body["round"]["items"]
    _answer(api, body, items[0])
    _answer(api, body, items[1], "")  # "I don't know"
    back = _get(api, body)["round"]
    assert (back["position"], back["score"]) == (2, 1)
    assert back["items"][0]["answer"]["correct"] is True
    assert back["items"][1]["answer"] == {
        "user_answer": "",
        "correct": False,
        "correct_answer": "ai",
        "explanation": "Parce que 1.",
    }
    assert [i["answer"] for i in back["items"][2:]] == [None] * 3
    assert [(i["id"], i["options"]) for i in back["items"]] == [
        (i["id"], i["options"]) for i in items
    ]


def test_the_end_of_a_round(api, user, topic):
    other = make_topic("other")
    body = _finish(api, _round(api, _start(api, topic)), wrong=[2])
    round_ = body["round"]
    assert (round_["completed"], round_["position"], round_["score"]) == (True, None, 4)
    assert (round_["result"]["score"], round_["result"]["total"]) == (4, 5)
    assert [i["answer"]["correct"] for i in round_["items"]] == [True, True, False, True, True]
    # Another point: not the one the session is on, although it was just missed.
    assert body["next"]["point"]["slug"] == other.slug
    assert body["next"]["others"] == []
    assert GrammarMastery.objects.get(user=user, topic=topic).attempts == 5
    more = _round(api, body)
    assert more["round"]["session_id"] != round_["session_id"]
    assert more["round"]["position"] == 0


def test_a_right_answer_with_help_scores_but_is_no_proof(api, topic):
    body = _round(api, _start(api, topic))
    first, second, third = body["round"]["items"][:3]
    GrammarSession.objects.update(helped=[first["id"], second["id"]])
    assert _answer(api, body, first)["running_score"] == 1
    _answer(api, body, second, "as")
    _answer(api, body, third)
    found = Attempt.objects.order_by("id").values_list("is_correct", "helped")
    assert list(found) == [(True, True), (False, False), (True, False)]


def test_a_removed_question_leaves_the_round_usable(api, topic):
    body = _round(api, _start(api, topic))
    gone = body["round"]["items"][0]["id"]
    GrammarDrillItem.objects.filter(pk=gone).delete()
    body = _get(api, body)
    assert gone not in [i["id"] for i in body["round"]["items"]]
    assert len(body["round"]["items"]) == 4
    assert _finish(api, body)["round"]["result"]["total"] == 4


def test_a_round_that_lost_every_question_makes_room_for_another(api, topic):
    body = _round(api, _start(api, topic))
    GrammarDrillItem.objects.filter(pk__in=[i["id"] for i in body["round"]["items"]]).delete()
    left = _get(api, body)
    assert left["round"] is None
    assert left["next"] is not None
    assert len(_round(api, left)["round"]["items"]) == 3
    GrammarDrillItem.objects.all().delete()
    empty = api.post(f"{URL}{body['conversation_id']}/round/")
    assert (empty.status_code, empty.json()) == (409, {"code": "no_questions"})


# Another point


def test_another_point_goes_on_in_the_same_session(api, topic):
    other = make_topic("other")
    body = _finish(api, _round(api, _start(api, topic)))
    changed = _switch(api, body, other)
    assert changed.status_code == 200
    changed = changed.json()
    assert changed["conversation_id"] == body["conversation_id"]
    assert changed["topic"]["slug"] == "other"
    assert changed["messages"][-1]["content"] == own_explanation(other)
    assert changed["round"] is None  # the earlier point's is over
    assert _switch(api, body, other).json() == changed
    assert Conversation.objects.get().title == "Le point other"
    assert "other" in _round(api, changed)["round"]["items"][0]["prompt"]


def test_no_other_point_while_a_round_is_open(api, topic):
    body = _round(api, _start(api, topic))
    refused = _switch(api, body, make_topic("other"))
    assert (refused.status_code, refused.json()) == (409, {"code": "round_open"})
    assert _get(api, body) == body


# The check


def test_the_check_ends_with_the_topic_of_its_first_wrong_answer(api):
    _library()
    body = _start(api, None)
    assert body["topic"] is None
    assert len(body["round"]["items"]) == 8
    assert body["messages"][0]["blocks"][0]["total"] == 8
    assert _start(api, None, expected=200) == body
    done = _finish(api, body, wrong=[3, 5])
    slug = body["round"]["items"][3]["prompt"].split()[0]
    point = done["next"]["point"]
    assert (point["slug"], point["why"], point["times"]) == (slug, "missed", 1)
    assert len(done["next"]["others"]) == 3
    assert slug not in [c["slug"] for c in done["next"]["others"]]
    assert "next" in done and done["round"]["result"]["new_status"] is None
    no_topic = api.post(f"{URL}{body['conversation_id']}/round/")
    assert (no_topic.status_code, no_topic.json()) == (409, {"code": "no_topic"})


def test_a_check_with_every_answer_right_offers_a_new_topic(api):
    _library()
    body = _start(api, None)
    asked = {item["prompt"].split()[0] for item in body["round"]["items"]}
    point = _finish(api, body)["next"]["point"]
    assert point["why"] == "new"
    assert point["slug"] not in asked


def test_the_point_after_the_check_goes_on_in_its_session(api):
    topics = _library()
    body = _finish(api, _start(api, None), wrong=[0])
    assert api.get(URL).json()["open"]["conversation_id"] == body["conversation_id"]
    changed = _switch(api, body, topics[0]).json()
    assert (changed["topic"]["slug"], changed["round"]) == ("t0", None)


def test_a_check_is_over_once_its_point_was_begun_from_the_plan(api):
    topics = _library()
    check = _finish(api, _start(api, None), wrong=[0])
    assert _start(api, None, expected=200) == check
    _finish(api, _round(api, _start(api, topics[0])))
    assert _open(api) is None


def test_a_missed_question_removed_after_the_check_is_not_all_right(api, user):
    """Its topic was missed all the same, so nothing is said to be new for the learner."""
    _library()
    body = _start(api, None)
    done = _finish(api, body, wrong=[2])
    GrammarDrillItem.objects.filter(pk=body["round"]["items"][2]["id"]).delete()
    after = _get(api, body)
    assert after["next"]["point"] == done["next"]["point"]
    assert after["next"]["point"]["why"] == "missed"


def test_a_reload_of_the_library_keeps_the_topic_of_a_session(api, topic):
    body = _start(api, topic)
    call_command("seed_grammar_booster_fr", "--reset", stdout=StringIO())
    assert _get(api, body)["topic"]["slug"] == "etre"


def test_a_check_without_questions(api):
    refused = api.post(URL, {"topic": None}, format="json")
    assert (refused.status_code, refused.json()) == (409, {"code": "no_questions"})
    assert not Conversation.objects.exists()


# Leaving and coming back


def _open(api):
    return api.get(URL).json()["open"]


def test_the_plan_offers_the_newest_session_with_something_left(api, topic):
    other = make_topic("other")
    assert _open(api) is None
    first = _start(api, topic)
    second = _round(api, _start(api, other))
    assert _open(api) == {
        "conversation_id": second["conversation_id"],
        "topic": {"id": other.id, "title": "Le point other", "slug": "other", "cefr_level": "B1"},
    }
    _finish(api, second)
    assert _open(api)["conversation_id"] == first["conversation_id"]
    CoachSession.objects.update(created_at=timezone.now() - timedelta(hours=24, minutes=1))
    assert _open(api) is None
    # It opens from the list all the same.
    assert _get(api, first)["topic"]["slug"] == "etre"


def test_an_open_check_is_offered_after_its_first_answer(api):
    _library()
    body = _start(api, None)
    _answer(api, body, body["round"]["items"][0])
    plan = api.get(URL).json()
    assert plan["check"] is False
    assert plan["open"] == {"conversation_id": body["conversation_id"], "topic": None}


def test_the_plan_creates_nothing(api, topic):
    api.get(URL)
    assert not Conversation.objects.exists()
    assert not GrammarMastery.objects.exists()


# Whose it is


def test_another_learner_s_session_is_a_404(api, topic):
    body = _round(api, _start(api, topic))
    path = f"{URL}{body['conversation_id']}/"
    for other in (client_of(UserFactory()), client_of(UserFactory(target_language="en"))):
        assert other.get(path).status_code == 404
        assert other.post(f"{path}round/").status_code == 404
        assert other.post(f"{path}topic/", {"topic": "etre"}, format="json").status_code == 404
    assert _open(client_of(UserFactory())) is None
    plain = Conversation.objects.create(
        user=CoachSession.objects.get().conversation.user, title="t", context="agent:grammar-coach"
    )
    assert api.get(f"{URL}{plain.pk}/").status_code == 404


def test_an_account_that_goes_meanwhile_is_a_404(api, user, topic):
    get_user_model().objects.filter(pk=user.pk).delete()
    assert api.post(URL, {"topic": "etre"}, format="json").status_code == 404


def test_the_backfill_keeps_the_help_an_answer_had(api, topic):
    body = _round(api, _start(api, topic))
    first = body["round"]["items"][0]
    GrammarSession.objects.update(helped=[first["id"]])
    _answer(api, body, first)
    Attempt.objects.all().delete()
    backfill_attempts()
    assert Attempt.objects.get().helped is True


def test_a_learner_of_english_starts_nothing(topic):
    coach_agent()
    english = client_of(UserFactory(target_language="en"))
    assert english.post(URL, {"topic": "etre"}, format="json").status_code == 404
    assert not Conversation.objects.exists()


# The round's card


def test_a_round_card_from_a_model_is_dropped():
    reply = 'Voici.\n```blocks\n[{"type": "grammar_round", "session_id": 1, "title": "x", "total": 5}]\n```'
    assert extract_blocks(reply) == ("Voici.", [])


def test_the_history_names_a_round_and_its_result(api, topic):
    body = _round(api, _start(api, topic))
    conversation = Conversation.objects.get()

    def line():
        return build_history(conversation, new_message="Et ?").messages[-2]["content"]

    assert line() == "[grammar round: Le point etre, 5 questions]"
    _finish(api, body, wrong=[1])
    assert line() == "[grammar round: Le point etre, 4 of 5 right]"
    assert drop_card_notes(f"Bravo.\n{line()}") == "Bravo."
    # A stored card can be older or odd.
    assert cards_note([{"type": "grammar_round"}]) == "[card: grammar_round]"
    assert grammar_round_block(1, "x", 5)["type"] == "grammar_round"


# Two requests at once


def _at_once(ask):
    """Two threads with their own connections, let go together."""
    gate, found = threading.Barrier(2), []

    def run():
        try:
            gate.wait(5)
            found.append(ask())
        finally:
            connection.close()

    threads = [threading.Thread(target=run) for _ in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(20)
    return found


postgres_only = pytest.mark.skipif(connection.vendor != "postgresql", reason="needs real row locks")


@postgres_only
@pytest.mark.django_db(transaction=True)
def test_two_starts_and_two_rounds_at_once_are_one_each(api, user, topic):
    attempt(user, topic, False)

    def post(path, data=None):
        response = client_of(user).post(path, data, format="json")
        return response.status_code, response.json().get("conversation_id")

    started = _at_once(lambda: post(URL, {"topic": "etre"}))
    # 409: the second press came while the explanation was being written.
    codes = sorted(code for code, _ in started)
    assert codes in ([200, 201], [201, 409])
    pk = Conversation.objects.get().pk
    assert {found for _, found in started} <= {pk, None}
    rounds = _at_once(lambda: post(f"{URL}{pk}/round/"))
    assert sorted(code for code, _ in rounds) == [200, 201]
    assert CoachSession.objects.count() == CoachRound.objects.count() == 1
    assert Message.objects.count() == 2


@postgres_only
@pytest.mark.django_db(transaction=True)
def test_two_checks_at_once_are_one(user):
    coach_agent()
    _library()
    found = _at_once(lambda: start(user, None)[0].pk)
    assert len(found) == 2 and len(set(found)) == 1
    assert GrammarSession.objects.count() == 1
