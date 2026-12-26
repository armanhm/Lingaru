"""Where the grammar coach begins: the learner's points in order, and the check."""

from datetime import timedelta

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from apps.agents.coach.points import CHECK_QUESTIONS, check_questions, choices, needs_check
from apps.core.models import Attempt, LearnerProfile, MapPoint
from apps.grammar.models import GrammarAnswer, GrammarMastery, GrammarSession
from tests.factories import UserFactory

from .coach_library import attempt, client_of, coach_agent, make_topic

pytestmark = pytest.mark.django_db

URL = "/api/agents/coach/"
LEVELS = ("A1", "A2", "B1", "B2", "C1", "C2")


@pytest.fixture
def user():
    return UserFactory(proficiency_level="B1")


def _mastery(user, topic, *, due_in=10.0, score=50, attempts=5):
    return GrammarMastery.objects.create(
        user=user,
        topic=topic,
        attempts=attempts,
        mastery_score=score,
        next_review_at=timezone.now() + timedelta(days=due_in),
    )


def _found(user, limit=4):
    return [(c.topic.slug, c.why, c.times) for c in choices(user, timezone.now(), limit)]


# The order


def test_missed_then_due_then_new_then_weakest(user):
    new, weakest, due, missed = (make_topic(s) for s in ("new", "weakest", "due", "missed"))
    _mastery(user, weakest)
    _mastery(user, due, due_in=-1)
    attempt(user, missed, False)
    assert _found(user) == [
        ("missed", "missed", 1),
        ("due", "due", 0),
        ("new", "new", 0),
        ("weakest", "weakest", 0),
    ]
    assert len(_found(user, limit=2)) == 2


def test_a_topic_is_named_once(user):
    topic = make_topic("all-of-them")
    attempt(user, topic, False)
    _mastery(user, topic, due_in=-3, score=0)
    assert _found(user) == [("all-of-them", "missed", 1)]


def test_missed_is_most_often_first_then_the_latest(user):
    often, early, late = (make_topic(s) for s in ("often", "early", "late"))
    attempt(user, often, False, days_ago=20)
    attempt(user, often, False, days_ago=19, source="core_chat")
    attempt(user, early, False, days_ago=5)
    attempt(user, late, False, days_ago=1)
    assert _found(user, 3) == [
        ("often", "missed", 2),
        ("late", "missed", 1),
        ("early", "missed", 1),
    ]


def test_a_mistake_older_than_thirty_days_is_not_lately(user):
    topic = make_topic("old")
    attempt(user, topic, False, days_ago=31)
    assert _found(user) == [("old", "weakest", 0)]


def test_four_right_answers_without_help_end_a_weak_point(user):
    topic = make_topic("etre")
    attempt(user, topic, True, days_ago=6)  # before the mistake: no proof
    attempt(user, topic, False, days_ago=5)
    for _ in range(3):
        attempt(user, topic, True, days_ago=2)
    attempt(user, topic, True, days_ago=1, helped=True)
    assert _found(user)[0][1] == "missed"
    attempt(user, topic, True, days_ago=1)
    assert _found(user)[0][1] == "weakest"


def test_many_missed_words_do_not_push_the_grammar_points_out(user):
    topic = make_topic("etre")
    attempt(user, topic, False, days_ago=3)
    for i in range(25):
        word = MapPoint.objects.create(kind="word", key=f"word:mot{i}", label_fr=f"mot{i}")
        for n in range(2):
            row = Attempt.objects.create(
                user=user,
                source="flashcard",
                source_ref=f"w{i}:{n}",
                skill="reading",
                is_correct=False,
            )
            row.points.add(word)
    assert _found(user) == [("etre", "missed", 1)]


def test_the_longest_overdue_comes_first(user):
    for slug, due_in in (("a", -1), ("b", -9), ("c", -4), ("d", 1)):
        _mastery(user, make_topic(slug), due_in=due_in)
    assert _found(user) == [("b", "due", 0), ("c", "due", 0), ("a", "due", 0), ("d", "weakest", 0)]


def test_new_is_a_topic_never_answered_anywhere(user):
    in_chat, in_drill, in_mastery, opened, _ = (
        make_topic(s, order=i)
        for i, s in enumerate(("chat", "drill", "mastery", "opened", "never"))
    )
    attempt(user, in_chat, False, days_ago=90, source="core_chat")
    session = GrammarSession.objects.create(user=user, topic=in_drill)
    GrammarAnswer.objects.create(
        session=session, drill_item=in_drill.drills.first(), is_correct=True
    )
    _mastery(user, in_mastery)
    # Begun, nothing answered: a mastery row without attempts.
    GrammarMastery.objects.create(user=user, topic=opened)
    found = [slug for slug, why, _ in _found(user) if why == "new"]
    assert found == ["opened", "never"]


@pytest.mark.parametrize(
    "level, expected",
    [
        ("A1", ["a1", "a2", "b1", "b2"]),
        ("A2", ["a2", "a1", "b1", "b2"]),
        ("B1", ["b1-first", "b1", "a2", "b2"]),
        ("B2", ["b2", "b1-first", "b1", "a2"]),
        ("C1", ["b2", "b1-first", "b1", "a2"]),
        ("C2", ["b2", "b1-first", "b1", "a2"]),
    ],
)
def test_new_topics_are_of_the_level_then_below_then_above(level, expected):
    for n, slug in enumerate(("a1", "a2", "b1", "b2")):
        make_topic(slug, slug.upper(), order=n + 1)
    if level[0] != "A":
        make_topic("b1-first", "B1", order=0)
    assert [slug for slug, _, _ in _found(UserFactory(proficiency_level=level))] == expected


def test_the_weakest_is_the_lowest_score(user):
    for slug, score in (("a", 40), ("b", 10), ("c", 70)):
        _mastery(user, make_topic(slug), score=score)
    assert [slug for slug, _, _ in _found(user)] == ["b", "a", "c"]


def test_a_topic_without_a_score_is_not_taken_for_the_weakest(user):
    """Practised in the daily session only: nothing says it is weak."""
    attempt(user, make_topic("daily"), True, source="core_session")
    _mastery(user, make_topic("low"), score=4)
    assert [slug for slug, _, _ in _found(user)] == ["low", "daily"]


def test_the_level_is_the_one_of_the_daily_session():
    for slug in ("a1", "a2", "b1", "b2"):
        make_topic(slug, slug.upper())
    harder = UserFactory(proficiency_level="B1")
    LearnerProfile.objects.create(user=harder, level_offset=1)
    assert _found(harder)[0][0] == "b2"
    # No level of their own: one below the target.
    unsure = UserFactory(proficiency_level="", target_level="B1")
    assert _found(unsure)[0][0] == "a2"


def test_the_level_below_comes_before_the_one_above_whatever_the_library_s_order(user):
    make_topic("above", "B2", order=0)
    make_topic("below", "A2", order=1)
    assert [slug for slug, _, _ in _found(user)] == ["below", "above"]


def test_an_answered_topic_without_a_score_is_still_a_point(user):
    """Only the check was answered, and it moves no score: there is always a point."""
    topic = make_topic("only")
    attempt(user, topic, True)
    assert _found(user) == [("only", "weakest", 0)]


def test_what_cannot_be_practised_is_never_chosen(user):
    few = make_topic("few", drills=4)
    off = make_topic("off", is_active=False)
    english = make_topic("english", language="en")
    for topic in (few, off):
        attempt(user, topic, False)
    for topic in (few, off, english):
        _mastery(user, topic, due_in=-1)
    assert _found(user) == []
    make_topic("good")
    assert [slug for slug, _, _ in _found(user)] == ["good"]


def test_another_learner_s_answers_change_nothing(user):
    topic = make_topic("etre")
    other = UserFactory()
    attempt(other, topic, False)
    _mastery(other, topic, due_in=-1)
    assert _found(user) == [("etre", "new", 0)]
    assert needs_check(user) is True


# The check


def test_the_check_is_for_a_learner_without_any_grammar_answer(user):
    topic = make_topic("etre")
    assert needs_check(user) is True
    GrammarMastery.objects.create(user=user, topic=topic)
    assert needs_check(user) is True
    attempt(user, topic, True, days_ago=400)
    assert needs_check(user) is False


def test_an_answer_or_a_score_alone_is_enough_to_know_the_learner(user):
    topic = make_topic("etre")
    session = GrammarSession.objects.create(user=user, topic=topic)
    GrammarAnswer.objects.create(session=session, drill_item=topic.drills.first(), is_correct=False)
    assert needs_check(user) is False
    other = UserFactory()
    _mastery(other, topic)
    assert needs_check(other) is False


def test_grammar_answered_in_english_does_not_count(user):
    topic = make_topic("tenses", language="en")
    session = GrammarSession.objects.create(user=user, topic=topic)
    GrammarAnswer.objects.create(session=session, drill_item=topic.drills.first(), is_correct=True)
    _mastery(user, topic)
    assert needs_check(user) is True


@pytest.mark.parametrize("level", LEVELS)
def test_the_check_has_eight_topics_at_every_level(level):
    # As in the library: two topics at A1, none at C1 and C2.
    for name, number in (("A1", 2), ("A2", 14), ("B1", 14), ("B2", 14)):
        for i in range(number):
            make_topic(f"{name.lower()}-{i}", name, order=i, category=f"cat{i % 4}", drills=5)
    make_topic("few", level, drills=4)
    questions = check_questions(UserFactory(proficiency_level=level))
    topics = [q.topic for q in questions]
    assert len(questions) == len({t.pk for t in topics}) == CHECK_QUESTIONS == 8
    expected = {"A1": {"A1": 2, "A2": 6}}.get(level, {min(level, "B2"): 8})
    assert {n: sum(t.cefr_level == n for t in topics) for n in expected} == expected
    assert len({t.category_id for t in topics}) == 4  # not eight topics of one kind


# The address


def test_the_plan(user):
    coach_agent()
    missed = make_topic("missed", "A2")
    for i in range(5):
        make_topic(f"new{i}", order=i)
    attempt(user, missed, False)
    body = client_of(user).get(URL)
    assert body.status_code == 200
    assert body.json() == {
        "check": False,
        "point": {
            "slug": "missed",
            "title": "Le point missed",
            "cefr_level": "A2",
            "why": "missed",
            "times": 1,
        },
        "others": [
            {
                "slug": f"new{i}",
                "title": f"Le point new{i}",
                "cefr_level": "B1",
                "why": "new",
                "times": 0,
            }
            for i in range(3)
        ],
        "open": None,
    }


def test_the_plan_of_somebody_new_is_the_check(user):
    coach_agent()
    for i in range(4):
        make_topic(f"new{i}", order=i)
    body = client_of(user).get(URL).json()
    assert (body["check"], body["point"]) == (True, None)
    assert [c["slug"] for c in body["others"]] == ["new0", "new1", "new2"]


def test_an_empty_library_has_no_check_and_no_point(user):
    coach_agent()
    assert client_of(user).get(URL).json() == {
        "check": False,
        "point": None,
        "others": [],
        "open": None,
    }


def test_who_has_no_coach(user):
    assert client_of(user).get(URL).status_code == 404  # no such agent
    agent = coach_agent()
    assert client_of(user).get(URL).status_code == 200
    assert client_of(UserFactory(target_language="en")).get(URL).status_code == 404
    assert APIClient().get(URL).status_code == 401
    agent.is_active = False
    agent.save()
    assert client_of(user).get(URL).status_code == 404


def test_the_queries_do_not_grow_with_the_answers(user):
    coach_agent()
    topics = [make_topic(f"t{i}", order=i) for i in range(6)]
    api = client_of(user)

    def queries():
        with CaptureQueriesContext(
            connection,
        ) as captured:
            assert api.get(URL).status_code == 200
        return len(captured)

    attempt(user, topics[0], False)
    attempt(user, topics[0], True)
    _mastery(user, topics[0])
    before = queries()
    for topic in topics[1:]:
        _mastery(user, topic, due_in=-1)
        for correct in (False, True, False, True):
            attempt(user, topic, correct)
    assert queries() == before
