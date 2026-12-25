"""How well the learner knows their words: the chart on the Progress page."""

from datetime import datetime, timedelta, timezone

import pytest
from rest_framework.test import APIClient

from apps.content.models import Lesson, Topic, Vocabulary
from apps.gamification.trend import MASTERED_STABILITY_DAYS
from apps.progress.models import ReviewLog, SRSCard
from apps.progress.services import review_card, undo_review
from tests.factories import UserFactory

pytestmark = pytest.mark.django_db

URL = "/api/progress/srs/words/"
NOW = datetime(2026, 3, 10, 12, 0, tzinfo=timezone.utc)


@pytest.fixture
def user():
    return UserFactory(target_language="fr", timezone="UTC")


def _get(user):
    client = APIClient()
    client.force_authenticate(user)
    response = client.get(URL)
    assert response.status_code == 200
    return response.json()


def _counts(body):
    return {group["key"]: group["count"] for group in body["groups"]}


def _card(user, stability=None, *, french="la pomme", english="apple", language="fr", **fields):
    topic, _ = Topic.objects.get_or_create(
        name_fr="T", name_en="T", order=1, difficulty_level=1, language=language
    )
    lesson, _ = Lesson.objects.get_or_create(
        topic=topic, type="vocab", title="L", order=1, difficulty=1, language=language
    )
    word = Vocabulary.objects.create(
        lesson=lesson, french=french, english=english, language=language
    )
    if stability is not None:
        fields = {"difficulty": 5.0, "last_reviewed_at": NOW, **fields}
    return SRSCard.objects.create(user=user, vocabulary=word, stability=stability, **fields)


def _own_card(user, word, meaning, *, language="fr", stability=3.0, difficulty=5.0):
    return SRSCard.objects.create(
        user=user,
        word=word,
        meaning=meaning,
        language=language,
        source="news",
        source_id=1,
        stability=stability,
        difficulty=difficulty,
        last_reviewed_at=NOW,
    )


def _answers(card, *ratings, counted=True, undone=False):
    """One answer a day, the last one yesterday."""
    first = card.reviews.model.with_undone.filter(card=card).count()
    for i, rating in enumerate(ratings):
        at = NOW - timedelta(days=first + i + 1)
        ReviewLog.objects.create(
            card=card,
            user=card.user,
            rating=rating,
            reviewed_at=at,
            day=at.date(),
            counted=counted,
            before={},
            ref=f"{first}-{i}",
            undone_at=at if undone else None,
        )


def test_it_needs_a_signed_in_learner():
    assert APIClient().get(URL).status_code == 401


def test_it_only_reads(user):
    client = APIClient()
    client.force_authenticate(user)
    assert client.post(URL, {}, format="json").status_code == 405


def test_no_word_started_is_all_zeros(user):
    _card(user)  # a card never answered

    assert _get(user) == {
        "total": 0,
        "mastered": 0,
        "groups": [
            {"key": "fresh", "count": 0},
            {"key": "settling", "count": 0},
            {"key": "known", "count": 0},
            {"key": "lasting", "count": 0},
        ],
        "hardest": [],
    }


@pytest.mark.parametrize(
    ("stability", "group", "mastered"),
    [
        (0.1, "fresh", 0),
        (6.99, "fresh", 0),
        (7, "settling", 0),
        (20.99, "settling", 0),
        (MASTERED_STABILITY_DAYS, "known", 1),
        (89.99, "known", 1),
        (90, "lasting", 1),
        (2000, "lasting", 1),
    ],
)
def test_a_word_is_in_one_group_by_its_stability(user, stability, group, mastered):
    _card(user, stability)

    body = _get(user)

    assert body["total"] == 1
    assert body["mastered"] == mastered
    assert _counts(body) == {
        "fresh": 0,
        "settling": 0,
        "known": 0,
        "lasting": 0,
        group: 1,
    }


@pytest.mark.parametrize(("learner", "other"), [("fr", "en"), ("en", "fr")])
def test_only_the_learners_own_words_in_the_language_they_learn(learner, other):
    user = UserFactory(target_language=learner)
    _card(user, 30, language=learner)
    _own_card(user, "le hibou", "the owl", language=learner)
    foreign = [
        _card(user, 30, language=other),
        _own_card(user, "le renard", "the fox", language=other),
        _card(UserFactory(target_language=learner), 30, language=learner),
    ]
    # Hard enough to be named, had they been this learner's words.
    for card in foreign:
        _answers(card, "again", "good", "good")

    body = _get(user)

    assert body["total"] == 2
    assert _counts(body) == {"fresh": 1, "settling": 0, "known": 1, "lasting": 0}
    assert body["hardest"] == []


def test_the_hardest_words_come_first_and_are_at_most_three(user):
    for french, english, difficulty in (
        ("facile", "easy", 3.0),
        ("pourtant", "however", 8.0),
        ("un article", "article", 7.0),
        ("le théâtre", "theatre", 9.0),
    ):
        card = _card(user, 2, french=french, english=english, difficulty=difficulty)
        _answers(card, "again", "good", "good")

    hardest = _get(user)["hardest"]

    assert [(word["word"], word["translation"]) for word in hardest] == [
        ("le théâtre", "theatre"),
        ("pourtant", "however"),
        ("un article", "article"),
    ]


def test_among_equally_difficult_words_the_least_firm_comes_first(user):
    cards = [
        _card(user, stability, french=french, difficulty=8.0)
        for french, stability in (("ferme", 9), ("fragile", 2), ("fragile aussi", 2))
    ]
    for card in cards:
        _answers(card, "again", "good", "good")

    # Then the older card, so that the order never changes by itself.
    words = [word["word"] for word in _get(user)["hardest"]]
    assert words == ["fragile", "fragile aussi", "ferme"]


def test_a_word_of_two_lessons_is_named_once_among_the_hardest(user):
    for french, difficulty in (
        ("l'école", 9.0),
        ("L\u2019École", 8.5),
        ("l'école", 8.0),
        ("pourtant", 7.0),
        ("un article", 6.0),
        ("facile", 3.0),
    ):
        _answers(_card(user, 2, french=french, difficulty=difficulty), "again", "good", "good")

    body = _get(user)

    assert [word["word"] for word in body["hardest"]] == ["l'école", "pourtant", "un article"]
    # Each card is learnt on its own, so the numbers count them all.
    assert body["total"] == 6


def test_a_hard_word_has_three_counted_answers_and_one_was_again(user):
    twice = _card(user, 2, french="deux fois")
    _answers(twice, "again", "again")
    never_missed = _card(user, 2, french="toujours su")
    _answers(never_missed, "hard", "hard", "hard")
    just_enough = _card(user, 2, french="assez")
    _answers(just_enough, "hard", "again", "good")

    assert [word["word"] for word in _get(user)["hardest"]] == ["assez"]


def test_undone_and_uncounted_answers_never_make_a_word_hard(user):
    practised = _card(user, 2, french="pratiqué")
    _answers(practised, "again", "good")
    _answers(practised, "again", "again", counted=False)
    taken_back = _card(user, 2, french="repris")
    _answers(taken_back, "again", "good")
    _answers(taken_back, "again", "again", undone=True)
    # The only "again" does not stand.
    known = _card(user, 2, french="su")
    _answers(known, "good", "good", "good")
    _answers(known, "again", counted=False)
    _answers(known, "again", undone=True)

    assert _get(user)["hardest"] == []


def test_a_first_answer_taken_back_leaves_the_word_not_started(user):
    card = _card(user)
    _, log, _ = review_card(user, card.pk, rating="good", now=NOW)
    assert _get(user)["total"] == 1

    undo_review(user, card.pk, log.ref, now=NOW)

    assert _get(user)["total"] == 0


@pytest.mark.parametrize(
    ("language", "word", "meaning"),
    [("fr", "le hibou", "the owl"), ("en", "the owl", "le hibou")],
)
def test_a_saved_word_is_shown_in_the_language_learned(language, word, meaning):
    user = UserFactory(target_language=language)
    card = _own_card(user, word, meaning, language=language)
    _answers(card, "again", "good", "good")

    assert _get(user)["hardest"] == [{"id": card.pk, "word": word, "translation": meaning}]


def test_a_word_saved_with_itself_as_its_meaning_has_no_translation(user):
    card = _own_card(user, "le hibou", "le hibou")
    _answers(card, "again", "good", "good")

    assert _get(user)["hardest"] == [{"id": card.pk, "word": "le hibou", "translation": ""}]


def test_the_queries_do_not_grow_with_the_cards(user, django_assert_num_queries):
    client = APIClient()
    client.force_authenticate(user)
    for i in range(25):
        card = _card(user, 1 + i * 5, french=f"mot {i}", difficulty=1 + i / 3)
        _answers(card, "again", "good", "good")

    # The counts, and the hardest words with their vocabulary.
    with django_assert_num_queries(2):
        response = client.get(URL)

    assert response.json()["total"] == 25
    assert len(response.json()["hardest"]) == 3
