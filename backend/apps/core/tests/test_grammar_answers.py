"""Typed grammar answers: one table of cases, checked everywhere a drill can be answered.

The same drill must get the same verdict from the shared checker, the grammar drill
endpoint, the morning session and a review (#309).
"""

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.grading import MAX_ANSWER_LENGTH, check_typed_grammar
from apps.core.models import Attempt, DailySession, ReviewSession
from apps.core.sessions.builder import session_date
from apps.core.sessions.today import check_answer
from apps.grammar.models import GrammarCategory, GrammarDrillItem, GrammarSession, GrammarTopic

User = get_user_model()

RIGHT, WRONG = "right", "wrong"

# given, expected, then "right", "wrong", or the spelling shown with a right answer that
# only missed accents.
CASES = [
    # Rule 1: case, spaces, final punctuation and the kind of apostrophe never matter.
    ("jouais", "jouais", RIGHT),
    ("Jouais", "jouais", RIGHT),
    ("  avais   prêté ", "avais prêté", RIGHT),
    ("avais\u00a0prêté", "avais prêté", RIGHT),
    ("j\u2019ai", "j'ai", RIGHT),
    ("j'ai", "j\u2019ai", RIGHT),
    ("Il pleut.", "il pleut", RIGHT),
    ("il pleut", "Il pleut !", RIGHT),
    ("il pleut ;", "il pleut", RIGHT),
    ("il pleut,", "il pleut", RIGHT),
    ("mange\u0301", "mangé", RIGHT),
    ("ÉTÉ", "été", RIGHT),
    ("joue", "jouais", WRONG),
    ("...", "jouais", WRONG),
    # Rule 2: only the accents differ.
    ("recois", "reçois", "reçois"),
    ("RECOIS", "reçois", "reçois"),
    ("reussiras", "réussiras", "réussiras"),
    ("étudie", "etudie", "etudie"),
    ("tres", "très", "très"),
    ("meme", "même", "même"),
    ("etudié", "étudié", "étudié"),
    ("avais etudié", "avais étudié", "avais étudié"),
    ("etait parti", "était parti", "était parti"),
    ("je t\u2019emmenerais", "Je t'emmènerais.", "Je t'emmènerais"),
    ("la-bas", "là-bas", "là-bas"),
    # Rule 3: a final é, ée, és or ées against the same letters without the accent.
    ("mange", "mangé", WRONG),
    ("mangé", "mange", WRONG),
    ("arrivee", "arrivée", WRONG),
    ("manges", "mangés", WRONG),
    ("arrivees", "arrivées", WRONG),
    ("crée", "créé", WRONG),
    ("élève", "élevé", WRONG),
    ("a sonne", "a sonné", WRONG),
    ("etaient arrivees hier", "étaient arrivées hier", WRONG),
    # Rule 3: the pairs, either way round, alone, in a sentence or after an elision.
    ("a", "à", WRONG),
    ("à", "a", WRONG),
    ("ou", "où", WRONG),
    ("où", "ou", WRONG),
    ("la", "là", WRONG),
    ("du", "dû", WRONG),
    ("sur", "sûr", WRONG),
    ("des", "dès", WRONG),
    ("A", "À", WRONG),
    ("il va a l'ecole", "Il va à l'école.", WRONG),
    ("il va à l'ecole", "Il va à l'école.", "Il va à l'école"),
    ("jusqu'a demain", "jusqu'à demain", WRONG),
    ("j'ai du partir", "j'ai dû partir", WRONG),
    # Whole sentences: the space before a final "?", of any kind or none, and hyphens.
    ("Êtes-vous français?", "Êtes-vous français ?", RIGHT),
    ("Êtes-vous français", "Êtes-vous français ?", RIGHT),
    ("Êtes-vous français\u00a0?", "Êtes-vous français ?", RIGHT),
    ("Êtes-vous français\u202f?", "Êtes-vous français ?", RIGHT),
    ("Êtes-vous français ?", "Êtes-vous français\u00a0?", RIGHT),
    ("etes-vous francais?", "Êtes-vous français ?", "Êtes-vous français"),
    ("J\u2019ai mangé du chocolat.", "J'ai mangé du chocolat.", RIGHT),
    ("j\u2019ai mange du chocolat", "J'ai mangé du chocolat.", WRONG),
    ("Va-t-il à Paris ?", "Va-t-il à Paris ?", RIGHT),
    ("va-t-il  à paris", "Va-t-il à Paris ?", RIGHT),
    ("Va-t-il à Paris\u00a0?", "Va-t-il à Paris ?", RIGHT),
    ("Va-t-il à Paris.", "Va-t-il à Paris ?", RIGHT),
    ("Va-t-il a Paris ?", "Va-t-il à Paris ?", WRONG),
    ("Va t il à Paris ?", "Va-t-il à Paris ?", WRONG),
    ("Va-t'il à Paris ?", "Va-t-il à Paris ?", WRONG),
    # Inside a hyphenated word: an accent added that makes another word is wrong, an
    # accent left out is right with the spelling shown.
    ("arrivé-t-il", "arrive-t-il", WRONG),
    ("À-t-il mangé ?", "A-t-il mangé ?", WRONG),
    ("Donne-là-moi", "Donne-la-moi", WRONG),
    ("arrivé-t-il à l'heure", "arrive-t-il à l'heure", WRONG),
    ("arrive-t-il", "arrivé-t-il", "arrivé-t-il"),
    ("celui-la", "celui-là", "celui-là"),
    ("nouveau-nes", "nouveau-nés", "nouveau-nés"),
    ("peut-etre", "peut-être", "peut-être"),
    ("celui-la a mange", "celui-là a mangé", WRONG),
    # A list of words: the same words in the same order, split by spaces or commas.
    ("ne, pas", "ne, pas", RIGHT),
    ("ne pas", "ne, pas", RIGHT),
    ("ne,pas", "ne, pas", RIGHT),
    ("NE  ,  pas.", "ne, pas", RIGHT),
    ("PAS  ne", "ne, pas", WRONG),
    ("je ne sais pas plus jamais", "ne, pas", WRONG),
    ("ne pas pas", "ne, pas", WRONG),
    ("merci non beaucoup", "merci, beaucoup", WRONG),
    ("a, là", "là, a", WRONG),
    ("ne", "ne, pas", WRONG),
    ("là a", "là, a", RIGHT),
    ("la a", "là, a", WRONG),
    ("pres tres", "près, très", "près, très"),
    # A sentence with a comma is not a list of words.
    ("Si elle vient je serai content.", "Si elle vient, je serai content.", WRONG),
    ("je serai content si elle vient", "Si elle vient, je serai content.", WRONG),
    ("si elle vient, je serai content", "Si elle vient, je serai content.", RIGHT),
]
IDS = [f"{given!r}-vs-{expected!r}" for given, expected, _ in CASES]
cases = pytest.mark.parametrize("given,expected,verdict", CASES, ids=IDS)


def _expected(verdict):
    """(correct, spelling) of a case's verdict."""
    if verdict in (RIGHT, WRONG):
        return verdict == RIGHT, None
    return True, verdict


@pytest.fixture
def learner(db):
    return User.objects.create_user(
        username="typist", email="typist@example.com", password="pw12345!x", target_language="fr"
    )


@pytest.fixture
def client(learner):
    api = APIClient()
    api.force_authenticate(user=learner)
    return api


@pytest.fixture
def topic(db):
    category = GrammarCategory.objects.create(name="Verbes", slug="verbes")
    return GrammarTopic.objects.create(category=category, title="T", slug="t", explanation="x")


def _item(expected, **over):
    return {
        "id": "q1",
        "kind": "short",
        "prompt": "p",
        "correct": expected,
        "accept": [expected],
        "explanation": "",
        "points": ["grammar:t"],
        "skill": "structures",
        "spot": True,
        **over,
    }


@cases
def test_the_shared_checker(given, expected, verdict):
    assert tuple(check_typed_grammar(given, [expected])) == _expected(verdict)


@pytest.mark.django_db
@cases
def test_the_drill_endpoint(client, learner, topic, given, expected, verdict):
    drill = GrammarDrillItem.objects.create(
        topic=topic, type="fill_blank", prompt="p", correct_answer=expected
    )
    session = GrammarSession.objects.create(user=learner, topic=topic, total=1)
    response = client.post(
        f"/api/grammar/sessions/{session.id}/answer/",
        {"drill_item_id": drill.id, "user_answer": given},
        format="json",
    )
    assert response.status_code == 200
    correct, spelling = _expected(verdict)
    assert (response.data["correct"], response.data["spelling"]) == (correct, spelling)
    assert Attempt.objects.get().is_correct is correct


@pytest.mark.django_db
@cases
def test_the_morning_session(client, learner, given, expected, verdict):
    if given == "...":
        pytest.skip("Today refuses a blank answer before it is checked")
    session = DailySession.objects.create(
        user=learner, date=session_date(learner), status="fallback", items=[_item(expected)]
    )
    response = client.post(
        "/api/core/today/answer/",
        {"session_id": session.id, "item_id": "q1", "answer": given},
        format="json",
    )
    assert response.status_code == 200
    correct, spelling = _expected(verdict)
    assert (response.data["correct"], response.data.get("spelling")) == (correct, spelling)
    # The stored answer carries it too, so a reload shows the same line.
    session.refresh_from_db()
    assert session.answers["q1"].get("spelling") == spelling


@pytest.mark.django_db
@cases
def test_a_review(client, learner, given, expected, verdict):
    if given == "...":
        pytest.skip("a review refuses a blank answer before it is checked")
    review = ReviewSession.objects.create(
        user=learner, date=timezone.localdate(), mode="due", items=[_item(expected)]
    )
    response = client.post(
        f"/api/core/review/{review.id}/answer/", {"item_id": "q1", "answer": given}, format="json"
    )
    assert response.status_code == 200
    correct, spelling = _expected(verdict)
    result = response.data["result"]
    assert (response.data["correct"], result.get("spelling")) == (correct, spelling)


def test_the_best_of_several_accepted_answers_wins():
    accepted = ["reçois", "recevais"]
    assert tuple(check_typed_grammar("recevais", accepted)) == (True, None)
    assert tuple(check_typed_grammar("recois", accepted)) == (True, "reçois")
    # An exact match counts before one that only misses accents.
    assert tuple(check_typed_grammar("tres", ["très", "tres"])) == (True, None)


@pytest.mark.parametrize("points", [["word:recevoir"], ["trap:x"], []])
def test_other_today_items_still_count_accents(points):
    item = _item("reçois", points=points)
    assert check_answer(item, "recois") is False
    assert check_answer(item, "reçois") is True


@pytest.mark.parametrize("given,right", [("a", False), ("à", True), ("À", True)])
def test_a_choice_stays_exact_in_today(given, right):
    item = _item("à", kind="mcq", options=["a", "à"])
    assert check_answer(item, given) is right


def test_a_choice_that_misses_only_an_accent_is_wrong_in_today():
    assert (
        check_answer(_item("reçois", kind="mcq", options=["recois", "reçois"]), "recois") is False
    )


@pytest.mark.django_db
@pytest.mark.parametrize("points", [["grammar:t"], ["word:x"]])
@pytest.mark.parametrize("kind", ["short", "mcq", "true_false"])
def test_today_and_review_refuse_an_answer_over_the_limit(client, learner, kind, points):
    item = _item(True if kind == "true_false" else "ai", kind=kind, points=points)
    session = DailySession.objects.create(
        user=learner, date=session_date(learner), status="fallback", items=[item]
    )
    review = ReviewSession.objects.create(
        user=learner, date=timezone.localdate(), mode="due", items=[item]
    )
    given = "." * MAX_ANSWER_LENGTH + "a"
    today = {"session_id": session.id, "item_id": "q1", "answer": given}
    assert client.post("/api/core/today/answer/", today, format="json").status_code == 400
    url = f"/api/core/review/{review.id}/answer/"
    assert client.post(url, {"item_id": "q1", "answer": given}, format="json").status_code == 400
    for stored in (session, review):
        stored.refresh_from_db()
        assert not stored.answers
    assert not Attempt.objects.exists()


@pytest.mark.django_db
def test_a_drill_refuses_an_answer_over_the_limit(client, learner, topic):
    drill = GrammarDrillItem.objects.create(topic=topic, prompt="p", correct_answer="ai")
    session = GrammarSession.objects.create(user=learner, topic=topic, total=1)
    response = client.post(
        f"/api/grammar/sessions/{session.id}/answer/",
        {"drill_item_id": drill.id, "user_answer": "a" * (MAX_ANSWER_LENGTH + 1)},
        format="json",
    )
    assert response.status_code == 400
    assert not Attempt.objects.exists()
