from datetime import date, timedelta

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.core.models import Attempt, DailySession, MapPoint
from apps.core.sessions.builder import local_now
from apps.discover.models import DiscoverCard

User = get_user_model()

URL = "/api/core/today/"
ANSWER_URL = "/api/core/today/answer/"

ITEMS = [
    {
        "id": "q1",
        "kind": "mcq",
        "prompt": "Choisissez",
        "options": ["a", "b", "c"],
        "correct": "b",
        "explanation": "Because b.",
        "points": ["grammar:x"],
        "skill": "structures",
    },
    {
        "id": "q2",
        "kind": "short",
        "prompt": "Quel temps?",
        "correct": "Il pleut",
        "accept": ["Il pleut", "Il pleut beaucoup"],
        "explanation": "Rain.",
        "points": [],
        "skill": "reading",
    },
    {
        "id": "q3",
        "kind": "true_false",
        "prompt": "Paris est en France.",
        "correct": True,
        "explanation": "Yes.",
        "points": [],
        "skill": "structures",
    },
]


def _user(name, **kw):
    kw.setdefault("target_language", "fr")
    return User.objects.create_user(
        username=name, email=f"{name}@example.com", password="pw12345!x", **kw
    )


def _client(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _session(user, **kw):
    kw.setdefault("status", "fallback")
    kw.setdefault("items", ITEMS)
    return DailySession.objects.create(user=user, date=local_now(user).date(), **kw)


def _post(client, session, item_id=None, answer=None, **extra):
    body = {"session_id": session.id, **extra}
    if item_id is not None:
        body["item_id"] = item_id
    if answer is not None:
        body["answer"] = answer
    return client.post(ANSWER_URL, body, format="json")


@pytest.fixture
def user(db):
    return _user("learner")


def test_today_builds_fallback_on_demand(user):
    DiscoverCard.objects.create(type="news", language="fr", title="Le marché", content_json={})
    response = _client(user).get(URL)
    assert response.status_code == 200
    session = DailySession.objects.get(user=user)
    assert session.status == "fallback"
    assert session.last_opened_at is not None
    assert response.data["id"] == session.id
    assert response.data["article"]["title"] == "Le marché"
    assert response.data["total"] == len(session.items)


def test_today_returns_existing_session(user):
    session = _session(user, examples=[{"fr": "Il pleut.", "en": "It rains.", "point": ""}])
    response = _client(user).get(URL)
    assert response.data["id"] == session.id
    assert DailySession.objects.count() == 1
    assert response.data["examples"] == session.examples
    assert response.data["total"] == 3
    assert response.data["answered"] == 0


def test_items_hide_answers_until_answered(user):
    session = _session(user)
    client = _client(user)
    items = client.get(URL).data["items"]
    for item in items:
        for hidden in ("correct", "explanation", "accept", "answer"):
            assert hidden not in item
    assert items[0]["options"] == ["a", "b", "c"]
    _post(client, session, "q1", "a")
    items = client.get(URL).data["items"]
    assert items[0]["answer"] == {
        "given": "a",
        "correct": False,
        "expected": "b",
        "explanation": "Because b.",
    }
    assert "correct" not in items[0]
    assert "answer" not in items[1]


def test_answer_records_attempt_with_ref_and_points(user):
    point = MapPoint.objects.create(kind="grammar", key="grammar:x", label_fr="X")
    session = _session(user)
    response = _post(_client(user), session, "q1", "b")
    assert response.status_code == 200
    assert response.data == {
        "correct": True,
        "expected": "b",
        "explanation": "Because b.",
        "answered": 1,
        "total": 3,
        "score": 1,
    }
    attempt = Attempt.objects.get(user=user)
    assert attempt.source == "core_session"
    assert attempt.source_ref == f"session:{session.id}:q1"
    assert attempt.skill == "structures"
    assert attempt.is_correct is True
    assert attempt.score == 1.0
    assert attempt.prompt == "Choisissez"
    assert attempt.user_answer == "b"
    assert attempt.expected_answer == "b"
    assert list(attempt.points.all()) == [point]


def test_answer_twice_keeps_one_attempt_and_same_result(user):
    session = _session(user)
    client = _client(user)
    first = _post(client, session, "q1", "a")
    second = _post(client, session, "q1", "b")
    assert first.data == second.data
    assert second.data["correct"] is False
    assert Attempt.objects.count() == 1
    assert Attempt.objects.get().user_answer == "a"


def test_unknown_item_is_404(user):
    session = _session(user)
    response = _post(_client(user), session, "nope", "a")
    assert response.status_code == 404
    assert Attempt.objects.count() == 0


def test_cannot_answer_another_users_session(user):
    other = _user("other")
    theirs = _session(other)
    _session(user)
    response = _post(_client(user), theirs, "q1", "b")
    assert response.status_code == 404
    theirs.refresh_from_db()
    assert theirs.answers == {}
    assert Attempt.objects.count() == 0


def test_missing_session_is_404_and_builds_nothing(user):
    assert (
        _client(user)
        .post(ANSWER_URL, {"session_id": 9999, "item_id": "q1", "answer": "a"}, format="json")
        .status_code
        == 404
    )
    assert DailySession.objects.count() == 0


def test_answer_after_midnight_goes_to_yesterdays_session(user):
    yesterday = DailySession.objects.create(
        user=user, date=local_now(user).date() - timedelta(days=1), status="fallback", items=ITEMS
    )
    response = _post(_client(user), yesterday, "q1", "b")
    assert response.status_code == 200
    assert response.data["correct"] is True
    assert DailySession.objects.count() == 1


def test_english_learner_gets_404_and_nothing_built(db):
    learner = _user("english", target_language="en")
    client = _client(learner)
    assert client.get(URL).status_code == 404
    response = client.post(
        ANSWER_URL, {"session_id": 1, "item_id": "q1", "answer": "a"}, format="json"
    )
    assert response.status_code == 404
    assert DailySession.objects.count() == 0


def test_anonymous_is_401(db):
    client = APIClient()
    assert client.get(URL).status_code == 401
    response = client.post(
        ANSWER_URL, {"session_id": 1, "item_id": "q1", "answer": "a"}, format="json"
    )
    assert response.status_code == 401


def test_minutes_and_returning_mistakes(user):
    point = MapPoint.objects.create(kind="grammar", key="grammar:x", label_fr="X", label_en="x")
    article = DiscoverCard.objects.create(type="news", language="fr", title="T", content_json={})
    session = _session(user, article=article, weather={"city": "Paris"}, returning_mistakes=2)
    session.targets.set([point])
    data = _client(user).get(URL).data
    assert data["minutes"] == 2 + 1 + 3
    assert data["returning_mistakes"] == 2
    assert data["targets"] == [
        {"key": "grammar:x", "label_fr": "X", "label_en": "x", "kind": "grammar"}
    ]
    assert data["weather"] == {"city": "Paris"}

    session.article = None
    session.weather = None
    session.save()
    data = _client(user).get(URL).data
    assert data["minutes"] == 3
    assert data["article"] is None
    assert data["weather"] is None


@pytest.mark.parametrize("given", ["Il pleut.", "  il   PLEUT ", "il pleut beaucoup."])
def test_short_answer_normalization(user, given):
    session = _session(user)
    response = _post(_client(user), session, "q2", given)
    assert response.data["correct"] is True
    assert response.data["expected"] == "Il pleut"


@pytest.mark.parametrize(
    "given,expected",
    [
        ("l\u2019\u00e9cole", "l'\u00e9cole"),
        ("j\u2019ai", "j'ai"),
        ("j' ai", "j'ai"),
        ("qu\u2019il", "qu'il"),
        ("e\u0301te\u0301", "\u00e9t\u00e9"),
        ("l'\u00e9cole", "l\u2019\u00e9cole"),
    ],
)
def test_short_answer_apostrophes_and_unicode(user, given, expected):
    session = _session(user, items=[{**ITEMS[1], "correct": expected, "accept": [expected]}])
    assert _post(_client(user), session, "q2", given).data["correct"] is True


def test_vocabulary_translation_hidden_until_answered(user):
    vocabulary = [{"fr": "le marché", "en": "the market"}, {"fr": "la pluie", "en": "the rain"}]
    article = DiscoverCard.objects.create(
        type="news", language="fr", title="T", content_json={"key_vocabulary": vocabulary}
    )
    item = {**ITEMS[1], "id": "q9", "prompt": "Translate: le marché", "correct": "the market"}
    session = _session(user, article=article, items=[item])
    client = _client(user)
    shown = client.get(URL).data["article"]["key_vocabulary"]
    assert shown == [{"fr": "le marché"}, {"fr": "la pluie", "en": "the rain"}]
    _post(client, session, "q9", "the market")
    shown = client.get(URL).data["article"]["key_vocabulary"]
    assert shown == vocabulary


def test_short_answer_keeps_accents(user):
    session = _session(user, items=[{**ITEMS[1], "correct": "été", "accept": ["été"]}])
    response = _post(_client(user), session, "q2", "ete")
    assert response.data["correct"] is False


@pytest.mark.parametrize(
    "given,expected",
    [(True, True), (False, False), ("true", True), ("false", False), ("True", True)],
)
def test_true_false_answers(user, given, expected):
    session = _session(user)
    response = _post(_client(user), session, "q3", given)
    assert response.data["correct"] is expected
    assert response.data["expected"] is True


def test_bad_payload_is_400(user):
    session = _session(user)
    client = _client(user)
    assert client.post(ANSWER_URL, {"session_id": session.id, "answer": "a"}).status_code == 400
    assert client.post(ANSWER_URL, {"session_id": session.id, "item_id": "q1"}).status_code == 400
    assert client.post(ANSWER_URL, {"item_id": "q1", "answer": "a"}).status_code == 400
    assert _post(client, session, "q3", "maybe").status_code == 400
    assert Attempt.objects.count() == 0


def test_score_counts_correct_answers(user):
    session = _session(user)
    client = _client(user)
    _post(client, session, "q1", "b")
    _post(client, session, "q2", "non")
    data = client.get(URL).data
    assert (data["answered"], data["total"], data["score"]) == (2, 3, 1)


def test_date_is_iso(user):
    session = _session(user)
    assert _client(user).get(URL).data["date"] == session.date.isoformat()
    assert isinstance(session.date, date)
