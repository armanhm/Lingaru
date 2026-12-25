"""The memory model behind the flashcards: whole days in, whole days out."""

from datetime import date, datetime, time, timedelta, timezone

import pytest
from fsrs import Card, Rating, Scheduler, State

from apps.progress.scheduling import MAX_INTERVAL_DAYS, Memory, from_sm2, recall, review, spread

DAY = date(2026, 3, 10)
RATINGS = {"again": Rating.Again, "hard": Rating.Hard, "good": Rating.Good}
RUNS = [
    ["good"] * 8,
    ["hard"] * 6,
    ["again"] * 4,
    ["again", "good", "good", "good"],
    ["good", "good", "again", "hard", "good", "good"],
]


def _library(target):
    return Scheduler(
        desired_retention=target / 100,
        learning_steps=(),
        relearning_steps=(),
        maximum_interval=MAX_INTERVAL_DAYS,
        enable_fuzzing=False,
    )


def _moment(day):
    return datetime.combine(day, time(), timezone.utc)


def _days(answer, day):
    return (answer.due_day - day).days


@pytest.mark.parametrize("target", [85, 90, 95])
@pytest.mark.parametrize("run", RUNS, ids="-".join)
def test_every_answer_is_the_librarys(run, target):
    library, card = _library(target), Card(card_id=1)
    memory, day = None, DAY
    for rating in run:
        answer = review(memory, rating, day, target=target, seed="7")
        expected = library.get_card_retrievability(card, _moment(day)) if memory else None
        card, _ = library.review_card(card, RATINGS[rating], _moment(day))

        assert answer.memory == Memory(card.stability, card.difficulty, day)
        assert answer.predicted == expected
        interval = 1 if rating == "again" else (card.due - _moment(day)).days
        assert abs(_days(answer, day) - interval) <= spread(interval)
        assert 1 <= _days(answer, day) <= MAX_INTERVAL_DAYS
        memory, day = answer.memory, answer.due_day


def test_the_first_answers_of_a_word():
    """The numbers a learner sees, at the balanced choice."""
    first = {r: _days(review(None, r, DAY, target=90, seed="7"), DAY) for r in RATINGS}
    assert first == {"again": 1, "hard": 1, "good": 2}


def test_a_known_word_goes_far():
    memory = Memory(stability=60.0, difficulty=5.0, day=DAY - timedelta(days=60))
    days = {r: _days(review(memory, r, DAY, target=90, seed="7"), DAY) for r in RATINGS}
    assert days["again"] == 1 and 60 < days["hard"] < days["good"]


@pytest.mark.parametrize("target", [85, 90, 95])
@pytest.mark.parametrize("known", [10, 21, 60, 365])
def test_a_forgotten_word_comes_back_the_next_day_however_long_it_was_known(known, target):
    memory = Memory(stability=float(known), difficulty=5.0, day=DAY - timedelta(days=known))
    answers = [review(memory, "again", DAY, target=target, seed=str(card)) for card in range(50)]
    assert {a.due_day for a in answers} == {DAY + timedelta(days=1)}

    # What is left of the word stays in its memory, so once known again it soon goes further.
    lapsed, _ = _library(target).review_card(_card(memory), Rating.Again, _moment(DAY))
    assert answers[0].memory == Memory(lapsed.stability, lapsed.difficulty, DAY)
    back = answers[0].due_day
    again = review(answers[0].memory, "good", back, target=target, seed="7")
    assert again.memory.stability > lapsed.stability


def test_surer_means_sooner():
    memory = Memory(stability=40.0, difficulty=5.0, day=DAY - timedelta(days=40))
    days = [_days(review(memory, "good", DAY, target=t, seed="7"), DAY) for t in (85, 90, 95)]
    assert days == sorted(days, reverse=True) and len(set(days)) == 3
    # The memory itself does not depend on the choice.
    assert len({review(memory, "good", DAY, target=t, seed="7").memory for t in (85, 95)}) == 1


def test_early_and_late_reviews_count_the_days_that_passed():
    def after(days):
        memory = Memory(stability=10.0, difficulty=5.0, day=DAY - timedelta(days=days))
        return review(memory, "good", DAY, target=90, seed="7")

    early, on_time, late = after(2), after(10), after(40)
    assert early.predicted > on_time.predicted > late.predicted
    assert on_time.predicted == pytest.approx(0.9)
    # A word still known after a long time was known better than thought.
    assert early.memory.stability < on_time.memory.stability < late.memory.stability


def test_two_answers_are_never_less_than_a_day_apart():
    """A learner who flies west can answer twice on one date: no steps in minutes."""
    same_day = Memory(stability=10.0, difficulty=5.0, day=DAY)
    ahead = Memory(stability=10.0, difficulty=5.0, day=DAY + timedelta(days=1))
    day_before = Memory(stability=10.0, difficulty=5.0, day=DAY - timedelta(days=1))
    expected = review(day_before, "good", DAY, target=90, seed="7")
    assert review(same_day, "good", DAY, target=90, seed="7") == expected
    assert review(ahead, "good", DAY, target=90, seed="7") == expected


def test_the_same_answer_gives_the_same_date_and_other_cards_spread_around_it():
    memory = Memory(stability=100.0, difficulty=5.0, day=DAY - timedelta(days=100))

    def due(seed, day=DAY):
        return _days(review(memory, "good", day, target=90, seed=seed), day)

    assert len({due("7") for _ in range(5)}) == 1
    days = {due(str(card)) for card in range(300)}
    middle = (_library(90).review_card(_card(memory), Rating.Good, _moment(DAY))[0].due).date()
    middle = (middle - DAY).days
    assert (min(days), max(days)) == (middle - spread(middle), middle + spread(middle))


def test_a_known_seed_keeps_its_date():
    """Pinned: another draw after an update would move a date that was already said."""
    memory = Memory(stability=100.0, difficulty=5.0, day=DAY - timedelta(days=100))
    assert [
        _days(review(memory, "good", DAY, target=90, seed=s), DAY) for s in ("1", "2", "3")
    ] == [253, 242, 248]


def test_a_year_at_the_most_and_not_all_on_one_day():
    memory = Memory(stability=5000.0, difficulty=2.0, day=DAY - timedelta(days=365))
    days = {
        _days(review(memory, "good", DAY, target=85, seed=str(card)), DAY) for card in range(300)
    }
    assert max(days) == MAX_INTERVAL_DAYS
    assert len(days) > 5


def test_short_intervals_are_not_spread():
    assert [spread(days) for days in (1, 2, 3, 20, 100, 365)] == [0, 0, 1, 1, 5, 18]


def test_recall_falls_with_the_days():
    memory = Memory(stability=10.0, difficulty=5.0, day=DAY)
    chances = [recall(memory, DAY + timedelta(days=n)) for n in (0, 1, 10, 100)]
    assert chances[0] == 1 and chances == sorted(chances, reverse=True)
    assert chances[2] == pytest.approx(0.9)
    assert recall(memory, DAY - timedelta(days=3)) == 1


@pytest.mark.parametrize("interval", [1, 6, 17, 60, 365])
@pytest.mark.parametrize("ease", [1.3, 1.96, 2.5, 2.8])
def test_an_sm2_card_keeps_its_interval_and_its_growth(interval, ease):
    stability, difficulty = from_sm2(interval, ease)

    card = _card(Memory(stability, difficulty, DAY))
    due = DAY + timedelta(days=interval)
    # Its date is the one the model would give it too.
    assert _library(90).get_card_retrievability(card, _moment(due)) == pytest.approx(0.9)
    # Known then, it grows as its ease said, as far as the model can.
    grown = review(Memory(stability, difficulty, DAY), "good", due, target=90, seed="7")
    assert 1 <= difficulty <= 10
    if 1 < difficulty < 10:
        assert grown.memory.stability / stability == pytest.approx(ease, rel=0.01)


def test_a_lower_ease_is_a_harder_word():
    difficulties = [from_sm2(17, ease)[1] for ease in (1.3, 1.7, 2.1, 2.5, 3.0)]
    assert difficulties == sorted(difficulties, reverse=True)


def test_a_card_without_an_interval_is_converted_as_one_day():
    assert from_sm2(0, 2.5) == from_sm2(1, 2.5)


def _card(memory):
    return Card(
        card_id=1,
        state=State.Review,
        stability=memory.stability,
        difficulty=memory.difficulty,
        last_review=_moment(memory.day),
    )
