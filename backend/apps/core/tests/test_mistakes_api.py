from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.attempts import new_ref, record_attempt
from apps.core.models import MapPoint

User = get_user_model()
URL = "/api/core/mistakes/by-point/"


@pytest.fixture
def user(db):
    return User.objects.create_user(
        username="mk", email="mk@example.com", password="pw12345!x", target_language="fr"
    )


@pytest.fixture
def client(user):
    c = APIClient()
    c.force_authenticate(user=user)
    return c


def _point(kind, slug, **kw):
    return MapPoint.objects.create(
        kind=kind,
        key=f"{kind}:{slug}",
        label_fr=kw.pop("label_fr", slug),
        label_en=kw.pop("label_en", ""),
        cefr_level=kw.pop("cefr_level", "A1"),
    )


def _attempt(user, points=(), ok=False, ago=timedelta(hours=1), **kw):
    return record_attempt(
        user,
        source="lesson_quiz",
        source_ref=new_ref("t"),
        skill="structures",
        is_correct=ok,
        points=points,
        created_at=timezone.now() - ago,
        **kw,
    )


def test_groups_mistakes_by_point(client, user):
    maison = _point("word", "maison", label_en="house")
    _attempt(user, [maison], prompt="p1", user_answer="a", expected_answer="b")
    _attempt(user, [maison], ago=timedelta(minutes=5), prompt="p2")
    res = client.get(URL)
    assert res.status_code == 200
    body = res.json()
    assert body["days"] == 30
    assert body["total_mistakes"] == 2
    assert body["untagged_mistakes"] == 0
    assert len(body["points"]) == 1
    entry = body["points"][0]
    assert entry["point"] == {
        "key": "word:maison",
        "kind": "word",
        "label_fr": "maison",
        "label_en": "house",
        "cefr_level": "A1",
    }
    assert entry["mistakes"] == 2
    assert entry["correct_since_last_mistake"] == 0
    last = entry["last_mistake"]
    assert last["prompt"] == "p2"
    assert set(last) == {"prompt", "user_answer", "expected_answer", "source", "created_at"}
    assert last["source"] == "lesson_quiz"


def test_orders_by_count_then_recency(client, user):
    a, b, c = (_point("word", s) for s in ("a", "b", "c"))
    _attempt(user, [a], ago=timedelta(hours=5))
    _attempt(user, [b], ago=timedelta(hours=1))
    _attempt(user, [c], ago=timedelta(hours=3))
    _attempt(user, [c], ago=timedelta(hours=4))
    keys = [p["point"]["key"] for p in client.get(URL).json()["points"]]
    assert keys == ["word:c", "word:b", "word:a"]


def test_counts_correct_attempts_since_last_mistake(client, user):
    p = _point("word", "p")
    _attempt(user, [p], ok=True, ago=timedelta(hours=10))
    _attempt(user, [p], ok=False, ago=timedelta(hours=5))
    _attempt(user, [p], ok=True, ago=timedelta(hours=3))
    _attempt(user, [p], ok=True, ago=timedelta(hours=1))
    entry = client.get(URL).json()["points"][0]
    assert entry["mistakes"] == 1
    assert entry["correct_since_last_mistake"] == 2


def test_other_users_correct_answers_do_not_count(client, user):
    other = User.objects.create_user(
        username="ot2", email="ot2@example.com", password="pw12345!x", target_language="fr"
    )
    p = _point("word", "p")
    _attempt(user, [p], ok=False, ago=timedelta(hours=5))
    _attempt(other, [p], ok=True, ago=timedelta(hours=3))
    _attempt(other, [p], ok=True, ago=timedelta(hours=1))
    entry = client.get(URL).json()["points"][0]
    assert entry["correct_since_last_mistake"] == 0


def test_untagged_mistakes_are_counted(client, user):
    p = _point("word", "p")
    _attempt(user, [p])
    _attempt(user)
    _attempt(user)
    body = client.get(URL).json()
    assert body["total_mistakes"] == 3
    assert body["untagged_mistakes"] == 2
    assert len(body["points"]) == 1


def test_window_excludes_older_attempts(client, user):
    p = _point("word", "p")
    _attempt(user, [p], ago=timedelta(days=40))
    _attempt(user, [p], ago=timedelta(days=2))
    body = client.get(URL, {"days": 7}).json()
    assert body["days"] == 7
    assert body["total_mistakes"] == 1
    assert body["points"][0]["mistakes"] == 1
    assert client.get(URL).json()["points"][0]["mistakes"] == 1
    assert client.get(URL, {"days": 365}).json()["points"][0]["mistakes"] == 2


@pytest.mark.parametrize("days", ["0", "366", "abc", "-3", "1.5", ""])
def test_invalid_days_is_400(client, days):
    res = client.get(URL, {"days": days})
    assert res.status_code == 400
    assert "detail" in res.json()


def test_only_own_attempts(client, user):
    other = User.objects.create_user(
        username="ot", email="ot@example.com", password="pw12345!x", target_language="fr"
    )
    p = _point("word", "p")
    _attempt(other, [p])
    _attempt(other)
    body = client.get(URL).json()
    assert body == {"days": 30, "total_mistakes": 0, "untagged_mistakes": 0, "points": []}


def test_anonymous_is_401(db):
    assert APIClient().get(URL).status_code == 401


def test_theme_hidden_when_a_specific_point_exists(client, user):
    theme = _point("theme", "travel")
    word = _point("word", "gare")
    only_theme = _point("theme", "food")
    mixed = _point("theme", "town")
    _attempt(user, [theme, word])
    _attempt(user, [only_theme])
    _attempt(user, [mixed, word])
    _attempt(user, [mixed])
    body = client.get(URL).json()
    assert body["total_mistakes"] == 4
    keys = {p["point"]["key"]: p["mistakes"] for p in body["points"]}
    assert "theme:travel" not in keys
    assert keys == {"word:gare": 2, "theme:food": 1, "theme:town": 2}


def test_points_capped_at_twenty(client, user):
    for i in range(25):
        _attempt(user, [_point("word", f"w{i}")])
    assert len(client.get(URL).json()["points"]) == 20


def _seed(user, n):
    for i in range(n):
        p = _point("word", f"q{n}_{i}")
        _attempt(user, [p])
        _attempt(user, [p], ok=True, ago=timedelta(minutes=1))


def test_query_count_is_flat(client, user, django_assert_max_num_queries):
    _seed(user, 3)
    with django_assert_max_num_queries(6):
        assert len(client.get(URL).json()["points"]) == 3
    _seed(user, 12)
    with django_assert_max_num_queries(6):
        assert len(client.get(URL).json()["points"]) == 15
