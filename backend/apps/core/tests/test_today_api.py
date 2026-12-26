from datetime import date, datetime, timedelta
from datetime import timezone as dt_tz
from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.models import Attempt, DailySession, LearnerPointState, MapPoint
from apps.core.sessions.builder import local_now, session_date
from apps.core.tasks import build_due_sessions
from apps.discover.models import DiscoverCard
from apps.grammar.models import GrammarCategory, GrammarTopic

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
    return DailySession.objects.create(user=user, date=session_date(user), **kw)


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
    response = _client(user).get(URL, {"open": "1"})
    assert response.status_code == 200
    session = DailySession.objects.get(user=user)
    assert session.status == "fallback"
    assert session.last_opened_at is not None
    assert response.data["id"] == session.id
    assert response.data["article"]["title"] == "Le marché"
    assert response.data["total"] == len(session.items)


def test_the_article_says_whether_it_is_from_the_magazine(user):
    news = {"article_fr": "Un texte."}
    for content, expected in ((news, False), ({**news, "magazine_slug": "le-marche"}, True)):
        card = DiscoverCard.objects.create(
            type="news", language="fr", title="Le marché", content_json=content
        )
        session = _session(user, article=card)
        assert _client(user).get(URL).data["article"]["is_magazine"] is expected
        session.delete()


def test_widget_get_does_not_open_the_session(user):
    """The dashboard widget's plain GET is a glance, not an opened session (Ruling 6)."""
    session = _session(user)
    assert _client(user).get(URL).status_code == 200
    session.refresh_from_db()
    assert session.last_opened_at is None


def test_today_page_get_opens_the_session(user):
    session = _session(user)
    client = _client(user)
    assert client.get(URL, {"open": "0"}).status_code == 200
    session.refresh_from_db()
    assert session.last_opened_at is None
    assert client.get(URL, {"open": "1"}).status_code == 200
    session.refresh_from_db()
    assert session.last_opened_at is not None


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
        "helped": False,
    }
    assert "correct" not in items[0]
    assert "answer" not in items[1]


def test_answer_records_attempt_with_ref_and_points(user):
    point = MapPoint.objects.create(kind="grammar", key="grammar:x", label_fr="X")
    session = _session(user)
    response = _post(_client(user), session, "q1", "b")
    assert response.status_code == 200
    assert response.data == {
        "given": "b",
        "correct": True,
        "expected": "b",
        "explanation": "Because b.",
        "answered": 1,
        "total": 3,
        "score": 1,
        "helped_right": 0,
        "helped": False,
        "key_vocabulary": None,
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


TRAP_ITEM = {
    "id": "q4",
    "kind": "mcq",
    "prompt": "Actuellement, je travaille à Lyon. « Actuellement » veut dire :",
    "options": ["actually", "currently"],
    "correct": "currently",
    "explanation": "Actuellement means currently; actually is en fait.",
    "points": ["trap:actuellement"],
    "skill": "structures",
    "trap_title": "actuellement means currently",
}


def test_trap_answer_carries_the_trap_title(user):
    session = _session(user, items=[*ITEMS, TRAP_ITEM])
    client = _client(user)
    # Before it is answered, the title would hint at the answer: it is not shown.
    unanswered = next(i for i in client.get(URL).data["items"] if i["id"] == "q4")
    assert "answer" not in unanswered
    assert "trap_title" not in unanswered
    assert "actuellement means currently" not in str(unanswered)
    response = _post(client, session, "q4", "actually")
    assert response.status_code == 200
    assert response.data["trap_title"] == "actuellement means currently"
    stored = next(i for i in client.get(URL).data["items"] if i["id"] == "q4")
    assert stored["answer"]["trap_title"] == "actuellement means currently"


def test_normal_answer_has_no_trap_title(user):
    session = _session(user)
    client = _client(user)
    response = _post(client, session, "q1", "a")
    assert "trap_title" not in response.data
    stored = next(i for i in client.get(URL).data["items"] if i["id"] == "q1")
    assert "trap_title" not in stored["answer"]


def test_answer_twice_keeps_one_attempt_and_same_result(user):
    session = _session(user)
    client = _client(user)
    first = _post(client, session, "q1", "a")
    second = _post(client, session, "q1", "b")
    assert first.data == second.data
    assert second.data["correct"] is False
    # The answer that counts, so a page that sent another one shows the right one.
    assert second.data["given"] == "a"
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
        {
            "key": "grammar:x",
            "label_fr": "X",
            "label_en": "x",
            "kind": "grammar",
            "grammar_slug": None,
            "attempts": 0,
            "strength": None,
            "reason": "new",
        }
    ]
    assert data["weather"] == {"city": "Paris"}

    session.article = None
    session.weather = None
    session.save()
    data = _client(user).get(URL).data
    assert data["minutes"] == 3
    assert data["article"] is None
    assert data["weather"] is None


@pytest.mark.parametrize(
    "given",
    ["Il pleut.", "  il   PLEUT ", "il pleut beaucoup.", "Il pleut !", "Il pleut?", "Il pleut ..."],
)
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


# ------------------------------------------------- the session day (Ruling 10)

NOW = "django.utils.timezone.now"


def _utc(*args):
    return datetime(*args, tzinfo=dt_tz.utc)


def test_session_date_starts_at_three_local(user):
    # Paris is UTC+2 in June.
    with patch(NOW, return_value=_utc(2026, 6, 1, 22, 30)):  # 00:30 on 2 June
        assert session_date(user) == date(2026, 6, 1)
    with patch(NOW, return_value=_utc(2026, 6, 2, 0, 59)):  # 02:59
        assert session_date(user) == date(2026, 6, 1)
    with patch(NOW, return_value=_utc(2026, 6, 2, 1, 0)):  # 03:00
        assert session_date(user) == date(2026, 6, 2)


def test_today_after_midnight_returns_the_evening_session(user):
    evening = DailySession.objects.create(
        user=user, date=date(2026, 6, 1), status="full", items=ITEMS
    )
    with patch(NOW, return_value=_utc(2026, 6, 1, 22, 30)):  # 00:30 local on 2 June
        response = _client(user).get(URL)
    assert response.data["id"] == evening.id
    assert DailySession.objects.count() == 1


def test_today_after_midnight_lets_the_nightly_build_the_new_day(user):
    Attempt.objects.create(user=user, source="lesson_quiz", source_ref="r:1", skill="reading")
    with patch(NOW, return_value=_utc(2026, 6, 1, 22, 30)):  # 00:30 local, nothing yet
        assert _client(user).get(URL).data["date"] == "2026-06-01"
    with (
        patch(NOW, return_value=_utc(2026, 6, 2, 1, 10)),  # 03:10 local
        patch("apps.core.sessions.builder.write_items_with_ai", return_value=None),
    ):
        assert build_due_sessions()["built"] == 1
    assert sorted(str(d) for d in DailySession.objects.values_list("date", flat=True)) == [
        "2026-06-01",
        "2026-06-02",
    ]
    with patch(NOW, return_value=_utc(2026, 6, 2, 5, 0)):  # 07:00 local
        assert _client(user).get(URL).data["date"] == "2026-06-02"


# ------------------------------------------------- answers and bad input


@pytest.mark.parametrize("item_id,given", [("q1", ""), ("q2", "   "), ("q2", " . "), ("q1", "?")])
def test_blank_answer_is_400_and_records_nothing(user, item_id, given):
    session = _session(user)
    assert _post(_client(user), session, item_id, given).status_code == 400
    assert Attempt.objects.count() == 0
    session.refresh_from_db()
    assert session.answers == {}


@pytest.mark.parametrize("session_id", [10**30, 2**63, 0, -1])
def test_out_of_range_session_id_is_404(user, session_id):
    _session(user)
    response = _client(user).post(
        ANSWER_URL, {"session_id": session_id, "item_id": "q1", "answer": "a"}, format="json"
    )
    assert response.status_code == 404


# ------------------------------------------------- no answers on the page (Ruling 11)

VOCABULARY = [
    {"fr": "la grève", "en": "strike"},
    {"fr": "le marché", "en": "the market"},
    {"fr": "l'Assemblée nationale", "en": "the National Assembly"},
    {"fr": "la pluie", "en": "the rain"},
]


def _vocab_session(user, items):
    article = DiscoverCard.objects.create(
        type="news", language="fr", title="T", content_json={"key_vocabulary": VOCABULARY}
    )
    return _session(user, article=article, items=items)


def _shown(user):
    return {e["fr"]: e.get("en") for e in _client(user).get(URL).data["article"]["key_vocabulary"]}


def test_mcq_naming_a_word_in_its_options_hides_its_translation(user):
    item = {**ITEMS[0], "prompt": "What does the article call a strike?"}
    item["options"] = ["la grève", "le marché", "la pluie"]
    _vocab_session(user, [item])
    shown = _shown(user)
    assert shown["la grève"] is None  # named in the options, and "strike" in the prompt
    assert shown["le marché"] is None
    assert shown["la pluie"] is None
    assert shown["l'Assemblée nationale"] == "the National Assembly"


def test_prompt_naming_a_word_without_its_article_hides_it(user):
    item = {**ITEMS[1], "id": "q2", "prompt": "Que veut dire « Grève » ?"}
    _vocab_session(user, [item])
    shown = _shown(user)
    assert shown["la grève"] is None
    assert shown["le marché"] == "the market"


def test_prompt_naming_the_english_hides_the_entry(user):
    item = {**ITEMS[1], "id": "q2", "prompt": "Translate into French: the market"}
    _vocab_session(user, [item])
    shown = _shown(user)
    assert shown["le marché"] is None
    assert shown["la grève"] == "strike"


def test_whole_words_only(user):
    item = {**ITEMS[1], "id": "q2", "prompt": "Les marchés ouvrent tôt. Vrai ?"}
    _vocab_session(user, [item])
    assert _shown(user)["le marché"] == "the market"


def test_answering_reveals_the_translation_in_the_post_response(user):
    item = {**ITEMS[1], "id": "q2", "prompt": "Translate: la grève", "correct": "strike"}
    item["accept"] = ["strike"]
    session = _vocab_session(user, [item, {**ITEMS[2], "prompt": "La pluie tombe."}])
    assert _shown(user)["la grève"] is None
    data = _post(_client(user), session, "q2", "strike").data
    shown = {e["fr"]: e.get("en") for e in data["key_vocabulary"]}
    assert shown["la grève"] == "strike"
    assert shown["la pluie"] is None  # still named by the open true/false
    assert _shown(user)["la grève"] == "strike"


# ------------------------------------------------- enriched target context


def test_today_targets_include_learner_state_and_grammar_slug(user):
    now = timezone.now()
    category = GrammarCategory.objects.create(name="Verbs", slug="verbs", language="fr")
    topic = GrammarTopic.objects.create(
        category=category,
        title="Le subjonctif présent",
        slug="subjonctif-present",
        explanation="Used after expressions of doubt.",
        language="fr",
    )
    p_came_back = MapPoint.objects.create(
        kind="grammar",
        key="grammar:subjonctif",
        label_fr="le subjonctif présent",
        label_en="present subjunctive",
        grammar_topic=topic,
    )
    p_due = MapPoint.objects.create(
        kind="grammar",
        key="grammar:en-y",
        label_fr="en et y",
        label_en="en and y",
    )
    p_weak = MapPoint.objects.create(
        kind="word",
        key="word:flaner",
        label_fr="flâner",
        label_en="to stroll",
    )
    p_new_word = MapPoint.objects.create(
        kind="word",
        key="word:emprunter",
        label_fr="emprunter",
        label_en="to borrow",
    )
    p_new_trap = MapPoint.objects.create(
        kind="trap",
        key="trap:actuellement",
        label_fr="actuellement",
        label_en="currently (not actually)",
    )

    LearnerPointState.objects.create(
        user=user,
        point=p_came_back,
        attempts=6,
        correct=3,
        strength=0.416,
        mistake_weight=2.0,
        last_mistake_at=now - timedelta(days=1),
        due_at=now - timedelta(hours=2),
    )
    LearnerPointState.objects.create(
        user=user,
        point=p_due,
        attempts=4,
        correct=3,
        strength=0.684,
        mistake_weight=0.0,
        due_at=now - timedelta(hours=1),
    )
    LearnerPointState.objects.create(
        user=user,
        point=p_weak,
        attempts=3,
        correct=1,
        strength=0.333,
        mistake_weight=0.0,
        due_at=now + timedelta(days=3),
    )

    session = _session(user)
    session.targets.set([p_came_back, p_due, p_weak, p_new_word, p_new_trap])

    data = _client(user).get(URL).data
    by_key = {t["key"]: t for t in data["targets"]}

    assert by_key["grammar:subjonctif"] == {
        "key": "grammar:subjonctif",
        "label_fr": "le subjonctif présent",
        "label_en": "present subjunctive",
        "kind": "grammar",
        "grammar_slug": "subjonctif-present",
        "attempts": 6,
        "strength": 0.42,
        "reason": "came_back",
    }
    assert by_key["grammar:en-y"]["reason"] == "due"
    assert by_key["grammar:en-y"]["strength"] == 0.68
    assert by_key["grammar:en-y"]["grammar_slug"] is None
    assert by_key["word:flaner"]["reason"] == "weak"
    assert by_key["word:flaner"]["strength"] == 0.33
    assert by_key["word:emprunter"]["reason"] == "new_word"
    assert by_key["word:emprunter"]["strength"] is None
    assert by_key["word:emprunter"]["attempts"] == 0
    assert by_key["trap:actuellement"]["reason"] == "new_trap"
    assert by_key["trap:actuellement"]["strength"] is None


def test_today_targets_query_count_is_bounded(user, django_assert_num_queries):
    category = GrammarCategory.objects.create(name="Tenses", slug="tenses", language="fr")
    points = []
    for i in range(6):
        topic = GrammarTopic.objects.create(
            category=category,
            title=f"Topic {i}",
            slug=f"topic-{i}",
            explanation="Explanation.",
            language="fr",
        )
        point = MapPoint.objects.create(
            kind="grammar",
            key=f"grammar:q-{i}",
            label_fr=f"Point {i}",
            label_en=f"Point {i}",
            grammar_topic=topic,
        )
        LearnerPointState.objects.create(user=user, point=point, attempts=2, strength=0.5)
        points.append(point)

    session = _session(user)
    session.targets.set(points)
    client = _client(user)
    # Prime LearnerProfile so mark_seen takes its steady-state single UPDATE.
    client.get(URL)

    # Bounded query count regardless of target count (no per-target grammar/state queries).
    with django_assert_num_queries(5):
        res = client.get(URL)
    assert res.status_code == 200
    assert len(res.data["targets"]) == 6


def test_target_reason_is_the_one_saved_when_the_session_was_built(user):
    point = MapPoint.objects.create(
        kind="grammar", key="grammar:accord", label_fr="l'accord", label_en="agreement"
    )
    LearnerPointState.objects.create(
        user=user, point=point, attempts=3, correct=1, strength=0.3, due_at=timezone.now()
    )
    session = _session(user, target_reasons={"grammar:accord": "came_back"})
    session.targets.set([point])
    data = _client(user).get(URL).data
    assert data["targets"][0]["reason"] == "came_back"
    assert data["targets"][0]["attempts"] == 3


def test_new_word_answered_wrong_today_stays_a_new_word(user):
    from apps.core.attempts import new_ref, record_attempt

    word = MapPoint.objects.create(
        kind="word", key="word:emprunter", label_fr="emprunter", label_en="to borrow"
    )
    session = _session(user, target_reasons={"word:emprunter": "new_word"})
    session.targets.set([word])
    record_attempt(
        user,
        source="core_session",
        source_ref=new_ref("t"),
        skill="vocabulary",
        is_correct=False,
        points=[word],
    )
    data = _client(user).get(URL).data
    target = data["targets"][0]
    assert target["reason"] == "new_word"
    assert target["attempts"] == 1
    assert data["returning_mistakes"] == 0


def test_session_built_before_saved_reasons_falls_back_to_live_state(user):
    now = timezone.now()
    saved = MapPoint.objects.create(kind="grammar", key="grammar:saved", label_fr="a")
    missing = MapPoint.objects.create(kind="grammar", key="grammar:missing", label_fr="b")
    LearnerPointState.objects.create(
        user=user,
        point=missing,
        attempts=4,
        correct=1,
        strength=0.4,
        mistake_weight=2.0,
        last_mistake_at=now - timedelta(days=1),
    )
    old = _session(user)
    old.targets.set([missing])
    assert old.target_reasons == {}
    assert _client(user).get(URL).data["targets"][0]["reason"] == "came_back"

    old.target_reasons = {"grammar:saved": "due"}
    old.save()
    old.targets.set([saved, missing])
    by_key = {t["key"]: t["reason"] for t in _client(user).get(URL).data["targets"]}
    assert by_key == {"grammar:saved": "due", "grammar:missing": "came_back"}
