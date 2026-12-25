"""The flashcards of the day: a few new words and the reviews, never the whole pile."""

from datetime import date, datetime, timedelta, timezone

import pytest
from django.contrib.auth import get_user_model
from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from apps.content.models import Lesson, Topic, Vocabulary
from apps.core.activity import day_of
from apps.core.map_builder import build_map
from apps.gamification.trend import weekly_report
from apps.progress import scheduling
from apps.progress.daily import MAX_PER_DAY, day_plan
from apps.progress.models import ReviewLog, SRSCard
from apps.progress.services import memory_of, recall_target, review_card, undo_review

pytestmark = pytest.mark.django_db

User = get_user_model()
NOW = datetime(2026, 3, 10, 9, 0, tzinfo=timezone.utc)
DAY = timedelta(days=1)


@pytest.fixture
def user():
    return User.objects.create_user(
        username="camille",
        email="camille@example.com",
        password="pw12345!x",
        target_language="fr",
        proficiency_level="B1",
        timezone="UTC",
    )


def _lesson(level=3, order=1, language="fr", lesson_order=1):
    topic = Topic.objects.create(
        name_fr=f"T{level}{order}",
        name_en=f"T{level}{order}{language}",
        order=order,
        difficulty_level=level,
        language=language,
    )
    return Lesson.objects.create(
        topic=topic,
        type="vocab",
        title="L",
        order=lesson_order,
        difficulty=1,
        language=language,
    )


def _seed(user, lesson, count, prefix="mot", **fields):
    """`count` seeded cards: due since they were made, never reviewed."""
    words = Vocabulary.objects.bulk_create(
        Vocabulary(lesson=lesson, french=f"{prefix}{n}", english=f"w{n}", language=lesson.language)
        for n in range(count)
    )
    fields = {"next_review_at": NOW - 100 * DAY, **fields}
    return SRSCard.objects.bulk_create(
        SRSCard(user=user, vocabulary=word, **fields) for word in words
    )


def _due(user, lesson, count, *, interval=3, overdue=1, prefix="revu"):
    """`count` cards reviewed before, whose time came `overdue` days ago."""
    due_at = NOW - overdue * DAY
    return _seed(
        user,
        lesson,
        count,
        prefix,
        interval_days=interval,
        repetitions=2,
        last_quality=5,
        last_reviewed_at=due_at - interval * DAY,
        next_review_at=due_at,
    )


def _numbers(plan):
    return plan.reviews, plan.new, plan.done, plan.waiting


def _words(plan):
    return [card.french_text for card in plan.cards]


def _rate(user, card, rating="good", now=NOW):
    return review_card(user, card.pk, rating=rating, now=now)


# -- how many ----------------------------------------------------------------------------


def test_a_seeded_pile_is_five_new_words(user):
    _seed(user, _lesson(), 1839)

    plan = day_plan(user, NOW)

    assert _numbers(plan) == (0, 5, 0, 0)
    assert plan.total == 5
    assert len(plan.cards) == 5
    assert plan.finished is False


def test_a_learner_without_cards_has_nothing_left(user):
    plan = day_plan(user, NOW)

    assert _numbers(plan) == (0, 0, 0, 0)
    assert plan.cards == []
    assert plan.finished is True


@pytest.mark.parametrize("choice", [0, 5, 10, 20])
def test_the_learner_chooses_how_many_new_words(user, choice):
    _seed(user, _lesson(), 30)
    user.preferences = {"srs_new_per_day": choice}

    assert day_plan(user, NOW).new == choice


@pytest.mark.parametrize("stored", [None, "10", 7, -1, True, [5]])
def test_an_unknown_stored_choice_is_the_default(user, stored):
    _seed(user, _lesson(), 30)
    user.preferences = {"srs_new_per_day": stored}
    assert day_plan(user, NOW).new == 5
    user.preferences = ["srs_new_per_day"]
    assert day_plan(user, NOW).new == 5


@pytest.mark.parametrize(
    ("due", "expected"),
    [(12, (12, 5, 0, 0)), (57, (57, 3, 0, 0)), (60, (60, 0, 0, 0)), (200, (60, 0, 0, 140))],
)
def test_reviews_fill_the_day_and_new_words_shrink(user, due, expected):
    lesson = _lesson()
    _seed(user, lesson, 30)
    _due(user, lesson, due)

    plan = day_plan(user, NOW)

    assert _numbers(plan) == expected
    assert plan.total <= MAX_PER_DAY
    assert [card.last_reviewed_at is None for card in plan.cards] == (
        [False] * plan.reviews + [True] * plan.new
    )


def test_a_whole_day_is_worked_off_and_then_finished(user):
    lesson = _lesson()
    _seed(user, lesson, 30)
    _due(user, lesson, 58)

    for left in range(MAX_PER_DAY, 0, -1):
        plan = day_plan(user, NOW)
        assert plan.total == left
        _rate(user, plan.cards[0])

    plan = day_plan(user, NOW)
    assert _numbers(plan) == (0, 0, 60, 0)
    assert plan.finished is True
    # Tomorrow brings five new words; the two learnt today come the day after.
    assert _numbers(day_plan(user, NOW + DAY)) == (0, 5, 0, 0)
    assert _numbers(day_plan(user, NOW + 2 * DAY)) == (2, 5, 0, 0)


def test_after_a_break_the_day_starts_with_the_words_known_best(user):
    lesson = _lesson()
    _due(user, lesson, 1, interval=1, overdue=21, prefix="fragile")
    _due(user, lesson, 1, interval=40, overdue=21, prefix="solide")
    _due(user, lesson, 1, interval=6, overdue=21, prefix="moyen")

    assert _words(day_plan(user, NOW)) == ["solide0", "moyen0", "fragile0"]


def test_the_words_known_best_are_those_the_model_expects_to_be_remembered(user):
    """Not the longest interval: one far overdue can be less sure than a shorter one."""
    lesson = _lesson()
    _due(user, lesson, 1, interval=40, overdue=120, prefix="long")
    _due(user, lesson, 1, interval=12, overdue=2, prefix="court")

    cards = day_plan(user, NOW).cards

    assert [card.french_text for card in cards] == ["court0", "long0"]
    today = day_of(user, NOW)
    chances = [scheduling.recall(memory_of(user, card), today) for card in cards]
    assert chances == sorted(chances, reverse=True)


def test_forgotten_words_open_the_day_however_long_ago(user):
    lesson = _lesson()
    _due(user, lesson, 1, interval=30, prefix="solide")
    recent, known, old = _seed(user, lesson, 3)
    _rate(user, old, "again", now=NOW - 21 * DAY)
    _rate(user, known, now=NOW - 2 * DAY)
    _rate(user, recent, "again", now=NOW - DAY)
    # A later practice answer that day does not make it a known word.
    _rate(user, recent, "good", now=NOW - DAY + timedelta(minutes=5))

    assert _words(day_plan(user, NOW)) == ["mot0", "mot2", "mot1", "solide0"]


def test_a_card_never_comes_back_on_the_day_it_was_answered(user):
    """Whole days: also on the day the clocks go back, which has 25 hours."""
    user.timezone = "Europe/Paris"
    (card,) = _seed(user, _lesson(), 1)
    morning = datetime(2026, 10, 24, 1, 10, tzinfo=timezone.utc)  # 03:10 in Paris
    _rate(user, card, "again", now=morning)
    card.refresh_from_db()
    assert day_of(user, card.next_review_at) == day_of(user, morning) + DAY

    assert _numbers(day_plan(user, morning + timedelta(hours=14))) == (0, 0, 1, 0)
    assert _numbers(day_plan(user, morning + timedelta(hours=26))) == (1, 0, 0, 0)


def test_a_new_word_answered_yesterday_leaves_todays_allowance(user):
    _seed(user, _lesson(), 30)
    late = day_plan(user, NOW).cards[:3]
    for card in late:
        review_card(user, card.pk, rating="hard", answered_at=NOW - DAY, now=NOW)

    # They count for yesterday, and their first review is today's.
    assert _numbers(day_plan(user, NOW)) == (3, 5, 0, 0)
    assert day_plan(user, NOW - DAY).done == 3


def test_a_review_whose_time_comes_tonight_belongs_to_today(user):
    lesson = _lesson()
    for hours, prefix in ((12, "soir"), (17, "nuit"), (18, "demain")):
        # 21:00, 02:00 (still today) and 03:00 (the next session day).
        _seed(
            user,
            lesson,
            1,
            prefix,
            last_reviewed_at=NOW - DAY,
            interval_days=1,
            next_review_at=NOW + timedelta(hours=hours),
        )

    assert sorted(_words(day_plan(user, NOW))) == ["nuit0", "soir0"]


def test_the_other_language_is_left_out(user):
    french, english = _lesson(), _lesson(language="en", order=2)
    _seed(user, french, 2)
    _seed(user, english, 30, prefix="word")
    _due(user, english, 10, prefix="seen")
    _rate(user, _due(user, english, 1, prefix="done")[0])
    SRSCard.objects.create(user=user, word="stroll", meaning="flâner", language="en")

    assert _numbers(day_plan(user, NOW)) == (0, 2, 0, 0)

    user.target_language = "en"
    assert _numbers(day_plan(user, NOW)) == (10, 5, 1, 0)


def test_another_learner_changes_nothing(user):
    lesson = _lesson()
    _seed(user, lesson, 3)
    other = User.objects.create_user(username="malik", email="m@example.com", password="x")
    word = Vocabulary.objects.first()
    _rate(other, SRSCard.objects.create(user=other, vocabulary=word))

    assert _numbers(day_plan(user, NOW)) == (0, 3, 0, 0)


# -- which new words ---------------------------------------------------------------------


def test_saved_words_first_then_the_level_by_frequency_then_the_lessons(user, tmp_path):
    user.preferences = {"srs_new_per_day": 20}
    easy = _lesson(level=1, order=1)
    later_lesson = _lesson(level=3, order=3)
    first_lesson = _lesson(level=3, order=2)

    def card(lesson, french, **fields):
        word = Vocabulary.objects.create(lesson=lesson, french=french, english="x", language="fr")
        return SRSCard.objects.create(user=user, vocabulary=word, **fields)

    card(later_lesson, "sans rang")
    card(later_lesson, "la ville")
    card(first_lesson, "aussi sans rang")
    card(first_lesson, "le quartier")
    card(easy, "le chat")
    card(easy, "gardé ensuite", saved_at=NOW - DAY)
    SRSCard.objects.create(
        user=user, word="flâner", meaning="stroll", language="fr", saved_at=NOW - 2 * DAY
    )
    ranks = tmp_path / "ranks.csv"
    ranks.write_text("rank,lemma\n10,chat\n40,quartier\n20,ville\n", encoding="utf-8")
    build_map(csv_path=ranks)

    assert _words(day_plan(user, NOW)) == [
        "flâner",
        "gardé ensuite",
        "la ville",
        "le quartier",
        "aussi sans rang",
        "sans rang",
        "le chat",
    ]


def test_a_learner_of_english_follows_the_lessons(user):
    user.target_language = "en"
    second, first = (
        _lesson(level=3, order=2, language="en"),
        _lesson(level=1, order=1, language="en"),
    )
    _seed(user, second, 2, prefix="b")
    _seed(user, first, 2, prefix="a")

    assert _words(day_plan(user, NOW)) == ["a0", "a1", "b0", "b1"]


# -- during the day ----------------------------------------------------------------------


def test_new_words_are_counted_by_their_first_review_on_any_device(user):
    lesson = _lesson()
    _seed(user, lesson, 30)
    (review,) = _due(user, lesson, 1)
    first, second = day_plan(user, NOW).cards[1:3]

    _rate(user, review)
    _rate(user, first, "again")
    _rate(user, second)
    _rate(user, first)  # practice at the end of the round

    assert _numbers(day_plan(user, NOW)) == (0, 3, 3, 0)


def test_an_undone_new_word_is_back_in_the_day(user):
    _seed(user, _lesson(), 30)
    cards = day_plan(user, NOW).cards
    for card in cards:
        _, last, _ = _rate(user, card)
    assert day_plan(user, NOW).finished is True

    undo_review(user, cards[-1].pk, last.ref, now=NOW)

    plan = day_plan(user, NOW)
    assert _numbers(plan) == (0, 1, 4, 0)
    assert plan.cards == [cards[-1]]


@pytest.mark.parametrize(("choice", "new"), [(10, 7), (5, 2), (0, 0)])
def test_the_choice_can_change_during_the_day(user, choice, new):
    _seed(user, _lesson(), 30)
    for card in day_plan(user, NOW).cards[:3]:
        _rate(user, card)

    user.preferences = {"srs_new_per_day": choice}

    assert day_plan(user, NOW).new == new


def test_the_target_can_change_during_the_day(user):
    """It counts from the next answer; what was answered keeps its date."""
    cards = _due(user, _lesson(), 3, interval=30)
    first, _, _ = _rate(user, cards[0])

    user.preferences = {"srs_target": 95}
    assert _numbers(day_plan(user, NOW)) == (2, 0, 1, 0)
    second, _, _ = _rate(user, cards[1])
    user.preferences = {"srs_target": 85}
    third, _, _ = _rate(user, cards[2])

    assert second.interval_days < first.interval_days < third.interval_days
    first.refresh_from_db()
    assert first.interval_days == (day_of(user, first.next_review_at) - day_of(user, NOW)).days


@pytest.mark.parametrize("stored", [None, "95", 80, 0.95, True, [95]])
def test_an_unknown_stored_target_is_the_default(user, stored):
    user.preferences = {"srs_target": stored}
    assert recall_target(user) == 90


def test_a_few_more_gives_waiting_reviews_then_new_words(user):
    lesson = _lesson()
    _seed(user, lesson, 30)
    _due(user, lesson, 64)
    for card in day_plan(user, NOW).cards:
        _rate(user, card)
    assert _numbers(day_plan(user, NOW)) == (0, 0, 60, 4)

    plan = day_plan(user, NOW, extra=10)
    assert _numbers(plan) == (4, 6, 60, 0)
    assert len(plan.cards) == 10

    for card in plan.cards:
        _, last, _ = _rate(user, card)
    assert _numbers(day_plan(user, NOW)) == (0, 0, 70, 0)

    # Undoing the last of them does not reopen a finished day.
    undo_review(user, plan.cards[-1].pk, last.ref, now=NOW)
    assert _numbers(day_plan(user, NOW)) == (0, 0, 69, 0)


def test_a_few_more_works_with_no_new_words_a_day(user):
    _seed(user, _lesson(), 3)
    user.preferences = {"srs_new_per_day": 0}

    assert day_plan(user, NOW).finished is True
    assert _numbers(day_plan(user, NOW, extra=10)) == (0, 3, 0, 0)


def test_the_number_of_queries_does_not_grow_with_the_cards(user, django_assert_num_queries):
    lesson = _lesson()
    _seed(user, lesson, 10)
    _due(user, lesson, 2)
    _rate(user, day_plan(user, NOW).cards[0])

    for _ in range(2):
        # The day's log, the reviews and the new words counted; then the level and both lists.
        with django_assert_num_queries(3):
            plan = day_plan(user, NOW)
        with django_assert_num_queries(3):
            assert [card.french_text for card in plan.cards]
        _seed(user, lesson, 1800, prefix="autre")
        _due(user, lesson, 40, prefix="encore")


def _after(user):
    plan = day_plan(user, NOW)
    assert plan.finished is True
    return plan.next_day, plan.more


def test_when_the_next_cards_come(user):
    lesson = _lesson()
    assert _after(user) == (None, False)  # no card at all

    _due(user, lesson, 1, interval=9, overdue=-6)
    _due(user, lesson, 1, interval=9, overdue=-8)
    assert _after(user) == (date(2026, 3, 16), False)

    # New words come tomorrow already, unless the learner wants none.
    _seed(user, lesson, 1)
    _rate(user, day_plan(user, NOW).cards[0], "again")
    assert _after(user) == (date(2026, 3, 11), False)
    _seed(user, lesson, 1, prefix="autre")
    user.preferences = {"srs_new_per_day": 0}
    SRSCard.objects.filter(last_reviewed_at=NOW).update(next_review_at=NOW + 7 * DAY)
    assert _after(user) == (date(2026, 3, 16), True)
    user.preferences = {"srs_new_per_day": 5}
    assert day_plan(user, NOW).finished is False


def test_reviews_beyond_the_day_come_tomorrow(user):
    _due(user, _lesson(), 65, interval=5)
    for card in day_plan(user, NOW).cards:
        _rate(user, card)
    assert day_plan(user, NOW).waiting == 5
    assert _after(user) == (date(2026, 3, 11), True)


def test_the_next_cards_never_come_today(user):
    """Also on the day the clocks go back, which has 25 hours."""
    user.timezone = "Europe/Paris"
    (card,) = _seed(user, _lesson(), 1)
    morning = datetime(2026, 10, 24, 1, 10, tzinfo=timezone.utc)
    _rate(user, card, "again", now=morning)
    assert day_plan(user, morning).next_day == day_of(user, morning) + DAY


# -- the places that show or count them ---------------------------------------------------


@pytest.fixture
def at_noon(monkeypatch):
    monkeypatch.setattr("django.utils.timezone.now", lambda: NOW)


@pytest.fixture
def api(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


DUE = "/api/progress/srs/due/"


def test_the_due_endpoint_gives_the_plan(api, user, at_noon):
    lesson = _lesson()
    _seed(user, lesson, 30)
    _due(user, lesson, 12)

    data = api.get(DUE).data

    assert data["plan"] == {
        "reviews": 12,
        "new": 5,
        "done": 0,
        "waiting": 0,
        "finished": False,
        "next_day": None,
        "more": False,
    }
    assert data["count"] == len(data["cards"]) == 17


def test_an_old_page_still_asks_with_a_limit(api, user, at_noon):
    _due(user, _lesson(), 30)

    data = api.get(DUE, {"limit": 20}).data

    assert data["count"] == len(data["cards"]) == 20
    assert data["plan"]["reviews"] == 30


def test_more_cards_after_the_end_of_the_day(api, user, at_noon):
    _seed(user, _lesson(), 30)
    for card in day_plan(user, NOW).cards:
        _rate(user, card)

    assert api.get(DUE).data == {
        "cards": [],
        "count": 0,
        "plan": {
            "reviews": 0,
            "new": 0,
            "done": 5,
            "waiting": 0,
            "finished": True,
            "next_day": date(2026, 3, 11),
            "more": True,
        },
    }
    more = api.get(DUE, {"more": 10}).data
    assert more["count"] == 10
    left = {name: more["plan"][name] for name in ("reviews", "new", "done", "finished")}
    assert left == {"reviews": 0, "new": 10, "done": 5, "finished": False}


def test_more_is_never_the_whole_pile(api, user, at_noon):
    _seed(user, _lesson(), 200)

    assert api.get(DUE, {"more": 5000}).data["count"] == 5 + 50


def test_a_page_that_only_counts_loads_no_card(user, api, at_noon):
    _seed(user, _lesson(), 3)
    with CaptureQueriesContext(connection) as queries:
        data = api.get(DUE, {"limit": 0}).data
    assert (data["cards"], data["count"], data["plan"]["new"]) == ([], 0, 3)
    assert not any("ease_factor" in query["sql"] for query in queries)


@pytest.mark.parametrize("params", [{"limit": "x"}, {"limit": -1}, {"more": "x"}, {"more": -5}])
def test_a_number_that_is_none_is_refused(api, params):
    assert api.get(DUE, params).status_code == 400


def test_every_count_is_the_plan(user, api, at_noon):
    from apps.bot.handlers.daily import _day_plan

    lesson = _lesson()
    _seed(user, lesson, 1839)
    _due(user, lesson, 12)
    _rate(user, day_plan(user, NOW).cards[0])
    total = day_plan(user, NOW).total
    assert total == 16

    home = api.get("/api/core/home/").data["rhythm"]["flashcards"]
    assert home == {"reviews": 11, "new": 5, "done": 1, "finished": False}
    assert home.items() <= api.get(DUE, {"limit": 0}).data["plan"].items()
    assert weekly_report(user, NOW)["srs"]["due"] == total
    assert _day_plan(user).total == total
    assert ReviewLog.objects.count() == 1
