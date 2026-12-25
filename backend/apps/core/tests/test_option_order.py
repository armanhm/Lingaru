"""The right choice is not always the first: options are mixed when a session is made,
then kept, so the order holds while a question is open and after a reload."""

import random

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.models import DailySession, MapPoint, Trap
from apps.core.sampling import mixed
from apps.core.sessions.builder import session_date
from apps.core.sessions.items import fallback_items
from apps.core.sessions.review import _grammar_items, _number, review_payload
from apps.grammar.models import GrammarCategory, GrammarDrillItem, GrammarTopic

OPTIONS = ["ai", "suis", "es", "a"]


def _user(name="mixer"):
    return get_user_model().objects.create_user(
        username=name, email=f"{name}@example.com", password="pw12345!x", target_language="fr"
    )


@pytest.fixture
def user(db):
    return _user()


@pytest.fixture
def client(user):
    api = APIClient()
    api.force_authenticate(user=user)
    return api


@pytest.fixture
def topic(db):
    category = GrammarCategory.objects.create(name="Verbes", slug="verbes")
    topic = GrammarTopic.objects.create(category=category, title="T", slug="t", explanation="x")
    for n in range(8):
        GrammarDrillItem.objects.create(
            topic=topic, type="mcq", prompt=f"p{n}", correct_answer="ai", options=OPTIONS
        )
    return topic


@pytest.fixture
def point(topic):
    return MapPoint.objects.create(
        kind="grammar", key="grammar:t", label_fr="T", grammar_topic=topic
    )


@pytest.fixture(autouse=True)
def seeded():
    """The same mix on every run, so no test passes or fails by luck."""
    state = random.getstate()
    random.seed(309)
    yield
    random.setstate(state)


def _places(items, answer="ai"):
    return {item["options"].index(answer) for item in items}


def test_mixed_is_a_copy_with_every_option_in_every_place():
    source = list(OPTIONS)
    places = set()
    for _ in range(100):
        options = mixed(source)
        assert sorted(options) == sorted(OPTIONS)
        places.add(options.index("ai"))
    assert places == {0, 1, 2, 3}
    assert source == OPTIONS
    assert mixed([]) == []
    assert mixed(None) == []


def test_a_drill_session_mixes_its_options(client, topic):
    response = client.post(
        "/api/grammar/sessions/start/", {"topic_id": topic.id, "mode": "drill"}, format="json"
    )
    assert response.status_code == 201
    items = response.data["items"]
    assert len(items) == 8
    assert all(sorted(i["options"]) == sorted(OPTIONS) for i in items)
    assert len(_places(items)) > 1
    # The drills themselves are not touched.
    assert all(d.options == OPTIONS for d in GrammarDrillItem.objects.all())


def test_the_right_choice_is_right_wherever_it_stands(client, topic):
    body = client.post(
        "/api/grammar/sessions/start/", {"topic_id": topic.id, "mode": "drill"}, format="json"
    ).data
    for item in body["items"]:
        reply = client.post(
            f"/api/grammar/sessions/{body['session_id']}/answer/",
            {"drill_item_id": item["id"], "user_answer": "ai"},
            format="json",
        )
        assert reply.data["correct"] is True


def test_today_mixes_the_drills_and_a_reload_keeps_the_order(client, user, point):
    items = fallback_items([point], None, "B1")
    assert len(items) == 8
    assert len(_places(items)) > 1
    session = DailySession.objects.create(
        user=user, date=session_date(user), status="fallback", items=items
    )
    shown = [client.get("/api/core/today/").data["items"] for _ in range(2)]
    assert shown[0] == shown[1]
    assert [i["options"] for i in shown[0]] == [i["options"] for i in items]
    # Answering one question moves nothing.
    client.post(
        "/api/core/today/answer/",
        {"session_id": session.id, "item_id": "q1", "answer": "ai"},
        format="json",
    )
    after = client.get("/api/core/today/").data["items"]
    assert after[0]["answer"]["correct"] is True
    assert [i["options"] for i in after] == [i["options"] for i in items]


def test_a_review_keeps_its_order_over_a_reload(user, point):
    from apps.core.models import ReviewSession

    items = _number(list(_grammar_items([point])))
    assert len(_places(items)) > 1
    review = ReviewSession.objects.create(
        user=user, date=timezone.localdate(), mode="due", items=items
    )
    shown = []
    for _ in range(2):
        review.refresh_from_db()
        shown.append([i["options"] for i in review_payload(review, user)["items"]])
    assert shown[0] == shown[1] == [i["options"] for i in items]


def test_a_trap_question_is_mixed_and_its_file_order_kept(db):
    point = MapPoint.objects.create(kind="trap", key="trap:x", label_fr="x")
    question = {
        "kind": "mcq",
        "prompt": "P",
        "options": OPTIONS,
        "correct": "ai",
        "explanation": "e",
    }
    trap = Trap.objects.create(
        point=point,
        trap_kind="false_friend",
        title="t",
        explanation="e",
        pairs=[{"wrong": "suis", "right": "ai", "lang": "fr"}],
        questions=[question],
    )
    places = {fallback_items([point], None, "B1")[0]["options"].index("ai") for _ in range(40)}
    assert len(places) > 1
    trap.refresh_from_db()
    assert trap.questions[0]["options"] == OPTIONS


def test_other_items_are_numbered_as_before():
    items = _number([{"kind": "true_false", "prompt": "P", "correct": True}, {"kind": "short"}])
    assert items == [
        {"id": "q1", "kind": "true_false", "prompt": "P", "correct": True},
        {"id": "q2", "kind": "short"},
    ]
