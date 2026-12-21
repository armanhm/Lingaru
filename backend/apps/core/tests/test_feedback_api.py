from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.learner.interests import TOPICS, interest_weights
from apps.core.models import DailySession, LearnerPointState, MapPoint, TopicInterest
from apps.core.sessions.builder import session_date
from apps.discover.models import DiscoverCard

User = get_user_model()

FEEDBACK = "/api/core/today/feedback/"
INTERESTS = "/api/core/interests/"
TODAY = "/api/core/today/"

ITEMS = [
    {
        "id": "q1",
        "kind": "mcq",
        "prompt": "Choisissez",
        "options": ["a", "b"],
        "correct": "b",
        "points": ["theme:t", "word:x", "grammar:y"],
        "skill": "reading",
    },
    {"id": "q2", "kind": "true_false", "prompt": "Vrai?", "correct": True, "points": ["theme:t"]},
    {"id": "q3", "kind": "true_false", "prompt": "Vrai?", "correct": True, "points": []},
]
ANSWERED = {"q1": {"given": "b", "correct": True}, "q2": {"given": True, "correct": True}}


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
    return _user("learner")


@pytest.fixture
def points(db):
    MapPoint.objects.create(kind="theme", key="theme:t", label_fr="T")
    word = MapPoint.objects.create(kind="word", key="word:x", label_fr="X")
    MapPoint.objects.create(kind="grammar", key="grammar:y", label_fr="Y")
    return word


def _session(user, topic="sports", answers=None, **kw):
    article = DiscoverCard.objects.create(
        type="news", language="fr", title="A", content_json={}, topic=topic
    )
    return DailySession.objects.create(
        user=user,
        date=session_date(user),
        status="fallback",
        items=ITEMS,
        article=article,
        answers=ANSWERED if answers is None else answers,
        **kw,
    )


def _fb(client, session, kind, **extra):
    return client.post(FEEDBACK, {"session_id": session.id, "kind": kind, **extra}, format="json")


def test_not_useful_sets_cooldown_once_and_undo_clears(user, points):
    session = _session(user)
    client = _client(user)
    before = timezone.now()
    response = _fb(client, session, "not_useful", item_id="q1", value=True)
    assert response.status_code == 200
    assert response.data["not_useful"] == ["q1"]
    state = LearnerPointState.objects.get(user=user, point=points)
    until = state.cooldown_until
    assert before + timedelta(days=14) <= until <= timezone.now() + timedelta(days=14)
    assert not LearnerPointState.objects.filter(point__kind="theme").exists()
    assert not LearnerPointState.objects.filter(point__kind="grammar").exists()

    _fb(client, session, "not_useful", item_id="q1", value=True)
    state.refresh_from_db()
    assert state.cooldown_until == until
    assert session.__class__.objects.get(pk=session.pk).feedback["not_useful"] == ["q1"]

    response = _fb(client, session, "not_useful", item_id="q1", value=False)
    assert response.data["not_useful"] == []
    state.refresh_from_db()
    assert state.cooldown_until is None
    assert _fb(client, session, "not_useful", item_id="q1", value=False).status_code == 200


def test_undo_keeps_a_cooldown_it_did_not_set(user, points):
    session = _session(user)
    client = _client(user)
    _fb(client, session, "not_useful", item_id="q1", value=True)
    other = timezone.now() + timedelta(days=30)
    LearnerPointState.objects.filter(user=user, point=points).update(cooldown_until=other)
    _fb(client, session, "not_useful", item_id="q1", value=False)
    assert LearnerPointState.objects.get(user=user, point=points).cooldown_until == other


def test_not_useful_without_a_word_or_grammar_point_only_flags(user, points):
    session = _session(user)
    response = _fb(_client(user), session, "not_useful", item_id="q2", value=True)
    assert response.data["not_useful"] == ["q2"]
    assert not LearnerPointState.objects.exists()


def test_not_useful_cools_a_trap_point_and_undo_restores_it(user, points):
    trap = MapPoint.objects.create(kind="trap", key="trap:librairie", label_fr="librairie")
    item = {
        "id": "q1",
        "kind": "mcq",
        "prompt": "Where do you borrow books?",
        "options": ["la bibliothèque", "la librairie"],
        "correct": "la bibliothèque",
        "points": ["trap:librairie"],
        "skill": "structures",
        "trap_title": "librairie means bookshop",
    }
    session = DailySession.objects.create(
        user=user,
        date=session_date(user),
        status="fallback",
        items=[item],
        answers={"q1": {"given": "x", "correct": False}},
    )
    previous = timezone.now() + timedelta(days=2)
    LearnerPointState.objects.create(user=user, point=trap, cooldown_until=previous)
    client = _client(user)
    before = timezone.now()
    assert _fb(client, session, "not_useful", item_id="q1", value=True).status_code == 200
    until = LearnerPointState.objects.get(user=user, point=trap).cooldown_until
    assert before + timedelta(days=14) <= until <= timezone.now() + timedelta(days=14)
    _fb(client, session, "not_useful", item_id="q1", value=False)
    assert LearnerPointState.objects.get(user=user, point=trap).cooldown_until == previous


def test_not_useful_on_unanswered_item_is_400(user, points):
    session = _session(user)
    client = _client(user)
    assert _fb(client, session, "not_useful", item_id="q3", value=True).status_code == 400
    assert _fb(client, session, "not_useful", item_id="nope", value=True).status_code == 400
    assert _fb(client, session, "not_useful", item_id="q1", value="yes").status_code == 400
    assert _fb(client, session, "bogus").status_code == 400
    assert not LearnerPointState.objects.exists()


def test_rating_stored_and_replaceable(user, points):
    session = _session(user)
    client = _client(user)
    assert _fb(client, session, "rating", value="too_hard").data["rating"] == "too_hard"
    assert _fb(client, session, "rating", value="about_right").data["rating"] == "about_right"
    session.refresh_from_db()
    assert session.feedback["rating"] == "about_right"
    assert _fb(client, session, "rating", value=None).data["rating"] is None
    assert _fb(client, session, "rating", value="huge").status_code == 400


def test_rating_on_settled_session_is_409_but_others_allowed(user, points):
    session = _session(user, settled=True)
    client = _client(user)
    response = _fb(client, session, "rating", value="too_easy")
    assert response.status_code == 409
    assert response.data == {"detail": "This session is closed."}
    assert _fb(client, session, "not_useful", item_id="q1", value=True).status_code == 200
    assert _fb(client, session, "less_topic", value=True).status_code == 200


def test_less_topic_applies_once_and_undo_restores(user, points):
    session = _session(user, topic="sports")
    client = _client(user)
    assert _fb(client, session, "less_topic", value=True).data["less_topic"] is True
    _fb(client, session, "less_topic", value=True)
    assert interest_weights(user)["sports"] == pytest.approx(0.35)
    assert _fb(client, session, "less_topic", value=False).data["less_topic"] is False
    _fb(client, session, "less_topic", value=False)
    assert interest_weights(user)["sports"] == pytest.approx(0.5)


def test_less_topic_on_misc_or_blank_applies_nothing(user, points):
    client = _client(user)
    for topic in ("misc", ""):
        DailySession.objects.all().delete()
        session = _session(user, topic=topic)
        assert _fb(client, session, "less_topic", value=True).data["less_topic"] is True
        assert _fb(client, session, "less_topic", value=False).data["less_topic"] is False
    assert not TopicInterest.objects.exists()


def test_other_users_session_is_404(user, points):
    other = _user("other")
    session = _session(other)
    client = _client(user)
    assert _fb(client, session, "rating", value="too_easy").status_code == 404
    assert (
        client.post(FEEDBACK, {"session_id": 10**9, "kind": "rating"}, format="json").status_code
        == 404
    )
    assert client.post(FEEDBACK, {"kind": "rating"}, format="json").status_code == 400


def test_english_learner_404_everywhere(db):
    learner = _user("english", target_language="en")
    session = _session(learner)
    client = _client(learner)
    assert _fb(client, session, "rating", value="too_easy").status_code == 404
    assert client.get(INTERESTS).status_code == 404
    assert client.post(INTERESTS, {"skip": True}, format="json").status_code == 404
    assert (
        client.patch(INTERESTS, {"topic": "sports", "picked": True}, format="json").status_code
        == 404
    )
    assert not TopicInterest.objects.exists()


def test_unauthenticated_is_rejected(db):
    assert APIClient().get(INTERESTS).status_code in (401, 403)
    assert APIClient().post(FEEDBACK, {}, format="json").status_code in (401, 403)


def test_interests_pick_skip_toggle(user):
    client = _client(user)
    data = client.get(INTERESTS).data
    assert data["set"] is False
    assert [t["topic"] for t in data["topics"]] == list(TOPICS)
    assert all(t["picked"] is False and t["weight"] == 0.5 for t in data["topics"])

    assert client.post(INTERESTS, {"picked": ["tech", "sports"]}, format="json").status_code == 200
    data = client.get(INTERESTS).data
    assert data["set"] is True
    by = {t["topic"]: t for t in data["topics"]}
    assert by["tech"] == {"topic": "tech", "picked": True, "weight": 1.0}
    assert by["world"] == {"topic": "world", "picked": False, "weight": 0.3}

    assert client.post(INTERESTS, {"skip": True}, format="json").status_code == 200
    data = client.get(INTERESTS).data
    assert data["set"] is True
    assert all(t["picked"] is False and t["weight"] == 0.5 for t in data["topics"])

    response = client.patch(INTERESTS, {"topic": "culture", "picked": True}, format="json")
    assert response.status_code == 200
    by = {t["topic"]: t for t in response.data["topics"]}
    assert by["culture"]["picked"] is True and by["culture"]["weight"] == 1.0


def test_a_settings_toggle_counts_as_setting_interests(user):
    """After a toggle in Settings, Today stops asking, so the card cannot wipe the toggle."""
    client = _client(user)
    assert client.get(INTERESTS).data["set"] is False
    assert (
        client.patch(INTERESTS, {"topic": "culture", "picked": True}, format="json").status_code
        == 200
    )
    assert client.get(INTERESTS).data["set"] is True


def test_unknown_topic_is_400(user):
    client = _client(user)
    assert client.post(INTERESTS, {"picked": ["tech", "misc"]}, format="json").status_code == 400
    assert client.post(INTERESTS, {"picked": "tech"}, format="json").status_code == 400
    assert client.post(INTERESTS, {}, format="json").status_code == 400
    assert (
        client.patch(INTERESTS, {"topic": "nope", "picked": True}, format="json").status_code == 400
    )
    assert (
        client.patch(INTERESTS, {"topic": "tech", "picked": "x"}, format="json").status_code == 400
    )
    assert not TopicInterest.objects.exists()


def test_today_payload_has_feedback_interests_set_topic(user, points):
    session = _session(user, topic="science")
    client = _client(user)
    data = client.get(TODAY).data
    assert data["article"]["topic"] == "science"
    assert data["interests_set"] is False
    assert data["feedback"] == {"not_useful": [], "rating": None, "less_topic": False}
    _fb(client, session, "rating", value="too_easy")
    _fb(client, session, "not_useful", item_id="q1", value=True)
    client.post(INTERESTS, {"skip": True}, format="json")
    data = client.get(TODAY).data
    assert data["interests_set"] is True
    assert data["feedback"] == {"not_useful": ["q1"], "rating": "too_easy", "less_topic": False}


@pytest.mark.parametrize("start", [0.05, 0.1])
def test_less_topic_undo_is_exact_near_the_lower_bound(user, points, start):
    TopicInterest.objects.create(user=user, topic="sports", weight=start)
    session = _session(user, topic="sports")
    client = _client(user)
    _fb(client, session, "less_topic", value=True)
    _fb(client, session, "less_topic", value=False)
    assert interest_weights(user)["sports"] == pytest.approx(start)


def test_undo_restores_the_cooldown_it_replaced_when_items_share_a_point(user, points):
    items = ITEMS + [{**ITEMS[0], "id": "q4"}]
    session = _session(user, answers={**ANSWERED, "q4": {"given": "b", "correct": True}})
    session.items = items
    session.save()
    client = _client(user)
    _fb(client, session, "not_useful", item_id="q1", value=True)
    first = LearnerPointState.objects.get(user=user, point=points).cooldown_until
    _fb(client, session, "not_useful", item_id="q4", value=True)
    _fb(client, session, "not_useful", item_id="q4", value=False)
    assert LearnerPointState.objects.get(user=user, point=points).cooldown_until == first


def test_undo_restores_a_cooldown_from_before(user, points):
    earlier = timezone.now() + timedelta(days=3)
    LearnerPointState.objects.create(user=user, point=points, cooldown_until=earlier)
    session = _session(user)
    client = _client(user)
    _fb(client, session, "not_useful", item_id="q1", value=True)
    _fb(client, session, "not_useful", item_id="q1", value=False)
    assert LearnerPointState.objects.get(user=user, point=points).cooldown_until == earlier


def test_empty_pick_and_non_object_bodies_are_400(user):
    client = _client(user)
    assert client.post(INTERESTS, {"picked": []}, format="json").status_code == 400
    for method in (client.post, client.patch):
        assert method(INTERESTS, [], format="json").status_code == 400
        assert method(INTERESTS, "x", format="json").status_code == 400
    assert client.post(FEEDBACK, [], format="json").status_code == 400
    assert client.post(FEEDBACK, "x", format="json").status_code == 400
