"""The right choice is not always the first: options are mixed when a session is made,
then kept, so the order holds while a question is open and after a reload."""

import random

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.models import DailySession, MapPoint, Trap
from apps.core.sampling import has_natural_order, mixed, mixed_for
from apps.core.sessions.builder import session_date
from apps.core.sessions.items import fallback_items
from apps.core.sessions.review import _grammar_items, _number, review_payload
from apps.grammar.models import GrammarCategory, GrammarDrillItem, GrammarTopic

OPTIONS = ["ai", "suis", "es", "a"]
PINNED = ["suis", "ai", "a", "es"]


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


# ---------------------------------------------------------------- an order kept without storing it


def test_mixed_for_gives_one_order_per_key():
    assert mixed_for("12:3:0", OPTIONS) == mixed_for("12:3:0", list(OPTIONS))
    # Written out: a new Python or a restart must not move an open question's options.
    assert mixed_for("12:3:0", OPTIONS) == PINNED
    # An option edited in the bank does not move the others.
    assert [o for o in mixed_for("12:3:0", ["ai", "suis", "es", "ont"]) if o != "ont"] == [
        o for o in PINNED if o != "a"
    ]
    assert len({tuple(mixed_for(f"{n}:3:0", OPTIONS)) for n in range(300)}) == 24
    assert mixed_for("k", None) == []


@pytest.mark.parametrize(
    "options",
    [
        ["Vrai", "Faux"],
        ["Vrai", "Faux", "On ne sait pas"],
        ["Oui", "Non"],
        ["true", "false"],
        ["1", "2", "3"],
        ["30 %", "20 %", "10 %"],
        ["3,50 €", "4,50 €", "5 €"],
        ["1 000 habitants", "2 000 habitants", "10 000 habitants"],
        ["Une heure", "Deux heures", "Trois heures"],
        ["À 9h30", "À 10h15", "À 10h45"],
        ["28 février", "3 mars", "1er avril"],
        ["En 1998", "En 2004", "En 2010"],
        ["lundi", "mardi", "jeudi"],
        ["samedi", "dimanche", "lundi"],
        ["Le bus", "Le train", "Les deux"],
        ["Le bus", "Le train", "Aucun des deux"],
        ["Le bus", "Le train", "Toutes ces réponses"],
        ["Le bus", "Le train", "Aucune de ces réponses"],
        ["The bus", "The train", "Both"],
        ["The bus", "The train", "None of the above"],
        ["The bus", "The train", "All of the above"],
        ["The bus", "The train", "Neither"],
        ["Le bus", "Le train", "A et B"],
        ["Le bus", "Le train", "Les réponses A et C"],
        ["9h", "9h30", "10h"],
        ["À 9 h", "À 9 h 30", "À midi"],
        ["8 heures", "8 heures et quart", "8 heures et demie", "9 heures moins le quart"],
        ["huit heures", "huit heures et demie", "neuf heures"],
        ["8 heures du matin", "2 heures de l'après-midi", "8 heures du soir"],
        ["9:30", "10:00", "10:15"],
        ["9 am", "11:30 am", "1 pm"],
        ["The bus", "The train", "None of these"],
        ["The bus", "The train", "All of these"],
        ["Le bus", "Le train", "Aucune réponse"],
        ["Le bus", "Le train", "Aucune des propositions"],
        ["Le bus", "Le train", "Aucune réponse n'est correcte."],
        ["Le bus", "Le train", "Toutes les propositions"],
        ["Le bus", "Le train", "Les deux sont possibles"],
        ["Vrai", "Faux", "Information non donnée"],
        ["True", "False", "Not stated"],
    ],
)
def test_options_with_a_natural_order_keep_it(options):
    assert has_natural_order(options)
    assert all(mixed_for(n, options) == options for n in range(20))


@pytest.mark.parametrize(
    "options",
    [
        [],
        ["seul"],
        OPTIONS,
        ["le", "la", "les"],
        # Numbers written in no order have none to keep.
        ["20 ans", "25 ans", "15 ans", "10 ans"],
        ["3", "2"],
        ["Dimanche", "Vendredi 14", "Samedi 15", "Samedi 22"],
        # Numbers in choices that say different things.
        ["Un thé et un pain", "Deux cafés", "Trois jus"],
        ["Réduction de 30%", "Hausse de 40%", "Baisse de 50%"],
        ["Les deux frères", "Le père", "La mère"],
        ["Aucun impôt", "Une taxe", "Tous les jours"],
        ["Aucun des voisins", "Le facteur", "La gardienne"],
        ["10h", "8h30", "9h"],
        ["Une heure", "Deux heures", "Trois heures", "Trente minutes"],
    ],
)
def test_other_options_have_no_natural_order(options):
    assert not has_natural_order(options)
