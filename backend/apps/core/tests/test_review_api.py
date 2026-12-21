from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.models import Attempt, LearnerPointState, MapPoint, ReviewSession, Trap
from apps.core.sessions.builder import session_date

User = get_user_model()

URL = "/api/core/review/"


def _user(name, **kw):
    kw.setdefault("target_language", "fr")
    return User.objects.create_user(
        username=name, email=f"{name}@example.com", password="pw12345!x", **kw
    )


def _client(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.fixture
def user(db):
    return _user("rev_api")


def _due_word(user, slug, english):
    point = MapPoint.objects.create(
        kind="word", key=f"word:{slug}", label_fr=slug, label_en=english
    )
    now = timezone.now()
    LearnerPointState.objects.create(
        user=user,
        point=point,
        attempts=1,
        mistake_weight=1.0,
        last_mistake_at=now - timedelta(hours=1),
        due_at=now - timedelta(days=1),
    )
    return point


def _due_trap(user):
    point = MapPoint.objects.create(kind="trap", key="trap:librairie", label_fr="librairie")
    Trap.objects.create(
        point=point,
        trap_kind="false_friend",
        title="librairie means bookshop",
        explanation="e",
        pairs=[{"wrong": "librairie", "right": "bibliothèque", "lang": "fr"}],
        questions=[
            {
                "kind": "mcq",
                "prompt": "Where do you borrow books?",
                "options": ["la bibliothèque", "la librairie"],
                "correct": "la bibliothèque",
                "explanation": "A librairie sells books.",
            }
        ],
    )
    now = timezone.now()
    LearnerPointState.objects.create(
        user=user,
        point=point,
        attempts=1,
        mistake_weight=1.0,
        last_mistake_at=now - timedelta(hours=1),
        due_at=now - timedelta(days=1),
    )
    return point


def _start(client, mode="due"):
    return client.post(URL, {"mode": mode}, format="json")


def test_learner_of_english_gets_404_everywhere(user):
    english = _user("anglais", target_language="en")
    _due_word(user, "chat", "cat")
    review = ReviewSession.objects.create(
        user=english, date=session_date(english), mode="due", items=[]
    )
    client = _client(english)
    assert client.get(URL).status_code == 404
    assert _start(client).status_code == 404
    assert client.get(f"{URL}{review.id}/").status_code == 404
    body = {"item_id": "q1", "answer": "cat"}
    assert client.post(f"{URL}{review.id}/answer/", body, format="json").status_code == 404
    body = {"item_id": "q1", "value": True}
    assert client.post(f"{URL}{review.id}/feedback/", body, format="json").status_code == 404


def test_anonymous_is_refused(db):
    assert APIClient().get(URL).status_code in (401, 403)


def test_summary(user):
    _due_word(user, "chat", "cat")
    resp = _client(user).get(URL)
    assert resp.status_code == 200
    assert resp.json() == {
        "due": 1,
        "next_due_at": None,
        "has_practised": True,
        "open_review_id": None,
    }


def test_bad_mode_is_400(user):
    _due_word(user, "chat", "cat")
    client = _client(user)
    assert _start(client, "random").status_code == 400
    assert client.post(URL, {}, format="json").status_code == 400
    assert not ReviewSession.objects.exists()


def test_nothing_to_review_is_409(user):
    resp = _start(_client(user))
    assert resp.status_code == 409
    assert resp.json() == {"detail": "Nothing to review."}


def test_payload_hides_solutions_until_answered(user):
    _due_word(user, "chat", "cat")
    _due_trap(user)
    client = _client(user)
    resp = _start(client)
    assert resp.status_code == 200
    data = resp.json()
    assert set(data) == {
        "id",
        "mode",
        "date",
        "items",
        "steps",
        "summary",
        "feedback",
        "still_due",
        "due_found",
    }
    assert (data["mode"], data["date"]) == ("due", session_date(user).isoformat())
    assert data["summary"] == {"answered": 0, "total": 2, "score": 0, "helped": 0}
    assert data["feedback"] == {"not_useful": []}
    assert data["still_due"] == 2
    assert data["due_found"] == 2
    assert data["steps"][0] == "Found 2 due points"
    for item in data["items"]:
        assert not {"correct", "accept", "explanation", "trap_title", "points"} & set(item)
    assert client.get(URL).json()["open_review_id"] == data["id"]
    again = client.get(f"{URL}{data['id']}/")
    assert again.status_code == 200
    assert again.json() == data


def test_answer_and_feedback_round_trip(user):
    _due_word(user, "chat", "cat")
    _due_trap(user)
    client = _client(user)
    data = _start(client).json()
    trap_id = next(i["id"] for i in data["items"] if i["prompt"].startswith("Where"))
    word_id = next(i["id"] for i in data["items"] if i["prompt"] == "Translate: chat")

    resp = client.post(
        f"{URL}{data['id']}/answer/", {"item_id": trap_id, "answer": "la librairie"}, format="json"
    )
    assert resp.status_code == 200
    assert resp.json() == {
        "correct": False,
        "helped": False,
        "result": {
            "given": "la librairie",
            "correct": False,
            "expected": "la bibliothèque",
            "explanation": "A librairie sells books.",
            "trap_title": "librairie means bookshop",
            "helped": False,
        },
        "summary": {"answered": 1, "total": 2, "score": 0, "helped": 0},
    }
    resp = client.post(
        f"{URL}{data['id']}/answer/", {"item_id": word_id, "answer": "cat"}, format="json"
    )
    assert resp.json()["correct"] is True
    assert resp.json()["summary"] == {"answered": 2, "total": 2, "score": 1, "helped": 0}
    assert Attempt.objects.filter(source="core_review").count() == 2

    shown = client.get(f"{URL}{data['id']}/").json()
    answered = {i["id"]: i for i in shown["items"]}
    assert answered[word_id]["answer"]["correct"] is True
    assert shown["still_due"] == 0

    url = f"{URL}{data['id']}/feedback/"
    resp = client.post(url, {"item_id": word_id, "value": True}, format="json")
    assert resp.status_code == 200
    assert resp.json() == {"not_useful": [word_id]}
    assert client.get(f"{URL}{data['id']}/").json()["feedback"] == {"not_useful": [word_id]}
    resp = client.post(url, {"item_id": word_id, "value": False}, format="json")
    assert resp.json() == {"not_useful": []}


def test_still_due_drops_after_answering(user):
    _due_word(user, "chat", "cat")
    _due_word(user, "chien", "dog")
    client = _client(user)
    data = _start(client).json()
    assert data["still_due"] == 2
    client.post(
        f"{URL}{data['id']}/answer/",
        {"item_id": data["items"][0]["id"], "answer": "nope"},
        format="json",
    )
    assert client.get(f"{URL}{data['id']}/").json()["still_due"] == 1


def test_bad_answer_and_feedback_requests(user):
    _due_word(user, "chat", "cat")
    client = _client(user)
    data = _start(client).json()
    answer = f"{URL}{data['id']}/answer/"
    feedback = f"{URL}{data['id']}/feedback/"
    assert client.post(answer, {"item_id": "q1"}, format="json").status_code == 400
    assert client.post(answer, {"item_id": 1, "answer": "x"}, format="json").status_code == 400
    assert client.post(answer, {"item_id": "q1", "answer": " "}, format="json").status_code == 400
    assert client.post(answer, {"item_id": "q9", "answer": "x"}, format="json").status_code == 404
    # Feedback needs an answered item and a true or false value.
    resp = client.post(feedback, {"item_id": "q1", "value": True}, format="json")
    assert resp.status_code == 400
    resp = client.post(feedback, {"item_id": "q1", "value": "yes"}, format="json")
    assert resp.status_code == 400
    assert client.post(feedback, ["x"], format="json").status_code == 400


def test_another_learners_review_is_404(user):
    _due_word(user, "chat", "cat")
    data = _start(_client(user)).json()
    other = _client(_user("autre"))
    assert other.get(f"{URL}{data['id']}/").status_code == 404
    body = {"item_id": "q1", "answer": "cat"}
    assert other.post(f"{URL}{data['id']}/answer/", body, format="json").status_code == 404
    body = {"item_id": "q1", "value": True}
    assert other.post(f"{URL}{data['id']}/feedback/", body, format="json").status_code == 404
    assert not Attempt.objects.exists()
    assert other.get(f"{URL}{2**63}/").status_code == 404


def test_double_tap_records_one_attempt(user):
    _due_word(user, "chat", "cat")
    client = _client(user)
    data = _start(client).json()
    assert _start(client, "weakest").json()["id"] == data["id"]
    url = f"{URL}{data['id']}/answer/"
    first = client.post(url, {"item_id": "q1", "answer": "dog"}, format="json").json()
    second = client.post(url, {"item_id": "q1", "answer": "cat"}, format="json").json()
    assert first == second
    assert first["correct"] is False
    assert Attempt.objects.filter(source="core_review").count() == 1
