"""The words and traps the daily session asks about come back by the memory model."""

import random
from datetime import date, datetime, timedelta, timezone
from importlib import import_module

import pytest
from django.apps import apps
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.content.models import Lesson, Topic, Vocabulary
from apps.core import attempts
from apps.core.attempts import record_attempt, safe_forget_attempt
from apps.core.learner import ranking
from apps.core.learner.ranking import rank_targets, score_state
from apps.core.learner.state import current_mistake_weight, rebuild_learner_state
from apps.core.models import Attempt, LearnerPointState, MapPoint, Trap
from apps.core.sessions import review
from apps.gamification.models import XPTransaction
from apps.progress import scheduling
from apps.progress.daily import MAX_PER_DAY, day_plan
from apps.progress.models import ReviewLog, SRSCard
from apps.progress.services import review_card
from tests.factories import UserFactory

pytestmark = pytest.mark.django_db
conversion = import_module("apps.core.migrations.0019_convert_session_points")

NOW = datetime(2026, 3, 10, 9, 0, tzinfo=timezone.utc)
DAY = timedelta(days=1)
TODAY = date(2026, 3, 10)
MEMORY = ("stability", "difficulty", "memory_day")
FIELDS = (
    "attempts",
    "correct",
    "mistake_weight",
    "strength",
    "last_practised_at",
    "last_mistake_at",
    "due_at",
    "cooldown_until",
    "repetitions",
    "ease",
    "interval_days",
    "converted_at",
    *MEMORY,
)


@pytest.fixture
def user():
    return UserFactory(username="camille", timezone="UTC")


@pytest.fixture
def word():
    return _point("pomme")


def _point(slug, kind="word", **fields):
    return MapPoint.objects.create(kind=kind, key=f"{kind}:{slug}", label_fr=slug, **fields)


def _answer(user, points, ok, at=NOW, *, source="core_session", ref=None, helped=False, **more):
    points = points if isinstance(points, list) else [points]
    return record_attempt(
        user,
        source=source,
        source_ref=ref or f"{source}:{Attempt.objects.count()}",
        skill="structures",
        is_correct=ok,
        points=points,
        created_at=at,
        helped=helped,
        **more,
    )


def _state(point):
    return LearnerPointState.objects.get(point=point)


def _memory(state):
    return scheduling.Memory(state.stability, state.difficulty, state.memory_day)


def _rows(user):
    return {
        s.point.key: {name: getattr(s, name) for name in FIELDS}
        for s in LearnerPointState.objects.filter(user=user).select_related("point")
    }


def _opens(day):
    """The session day opens at 03:00 (the learner's zone is UTC here)."""
    return datetime(day.year, day.month, day.day, 3, tzinfo=timezone.utc)


# ---------------------------------------------------------------- one answer


@pytest.mark.parametrize("source", ["core_session", "core_review", "core_followup"])
@pytest.mark.parametrize(
    ("ok", "helped", "rating"),
    [(True, False, "good"), (True, True, "hard"), (False, False, "again")],
)
@pytest.mark.parametrize("kind", ["word", "trap"])
def test_the_point_a_question_asks_about_moves_by_the_model(user, kind, ok, helped, rating, source):
    point = _point("pomme", kind)
    _answer(user, point, ok, helped=helped, source=source)
    state = _state(point)
    seed = f"{user.pk}:{point.key}"
    expected = scheduling.review(None, rating, TODAY, target=90, seed=seed)
    assert _memory(state) == expected.memory
    assert state.due_at == _opens(expected.due_day)

    back = NOW + 9 * DAY
    _answer(user, point, ok, back, helped=helped, source=source)
    then = scheduling.review(expected.memory, rating, TODAY + 9 * DAY, target=90, seed=seed)
    due_day = min(then.due_day, TODAY + 12 * DAY) if helped else then.due_day
    state = _state(point)
    assert _memory(state) == then.memory
    assert state.due_at == _opens(due_day)
    assert state.interval_days == (due_day - TODAY - 9 * DAY).days


@pytest.mark.parametrize("kind", ["word", "trap"])
@pytest.mark.parametrize("known", [1, 10, 30, 365])
def test_right_with_help_is_back_within_three_days_and_then_as_the_model_says(user, known, kind):
    point = _point("pomme", kind)
    # Met before the model: its memory starts from this interval, `known` days ago.
    LearnerPointState.objects.create(
        user=user,
        point=point,
        attempts=1,
        interval_days=known,
        last_practised_at=NOW - known * DAY,
        converted_at=NOW - known * DAY,
        **_start(known),
    )
    seed = f"{user.pk}:{point.key}"
    start = scheduling.Memory(**_model(known))

    _answer(user, point, True, helped=True)
    hard = scheduling.review(start, "hard", TODAY, target=90, seed=seed)
    state = _state(point)
    assert _memory(state) == hard.memory
    due_day = min(hard.due_day, TODAY + 3 * DAY)
    assert state.due_at == _opens(due_day)
    assert state.interval_days == (due_day - TODAY).days <= 3

    _answer(user, point, True, _opens(due_day) + timedelta(hours=6))
    good = scheduling.review(hard.memory, "good", due_day, target=90, seed=seed)
    state = _state(point)
    assert _memory(state) == good.memory
    assert state.due_at == _opens(good.due_day)
    if known >= 10:
        assert good.due_day > due_day + 10 * DAY


def _model(known):
    stability, difficulty = scheduling.from_sm2(known, 2.5)
    return {"stability": stability, "difficulty": difficulty, "day": TODAY - known * DAY}


def _start(known):
    model = _model(known)
    return {
        "stability": model["stability"],
        "difficulty": model["difficulty"],
        "memory_day": model["day"],
    }


def test_a_rebuild_keeps_the_three_days_after_help(user):
    """Real answers, to memories of about 1, 10, 30 and 365 days, then without help."""
    helped_at = {"a": 1, "b": 13, "c": 59, "d": 2000}
    reached = []
    for slug, last in helped_at.items():
        point = _point(slug)
        days = [day for day in (0, 2, 13, 59, 222, 587, 952) if day < last]
        for day in days:
            _answer(user, point, True, NOW + day * DAY, ref=f"{slug}{day}")
        reached.append(_state(point).stability)
        _answer(user, point, True, NOW + last * DAY, helped=True, ref=f"{slug}-help")
        assert _state(point).due_at <= _opens(TODAY + (last + 3) * DAY)
        live = _rows(user)
        rebuild_learner_state(user)
        assert _rows(user) == live
        _answer(user, point, True, NOW + (last + 3) * DAY, ref=f"{slug}-alone")
        live = _rows(user)
        rebuild_learner_state(user)
        assert _rows(user) == live
    assert reached == sorted(reached) and reached[0] < 5 and reached[-1] > 365


def test_a_new_word_right_with_help_comes_back_the_next_day(user, word):
    _answer(user, word, True, helped=True)
    assert _state(word).due_at == _opens(TODAY + DAY)


def test_the_flashcards_hard_button_keeps_the_models_date(user, word, lesson):
    card = _card(user, lesson, "la pomme", due_in=-1)
    card, _, _ = review_card(user, card.pk, rating="hard", now=NOW)
    assert card.next_review_at > NOW + 20 * DAY


def test_what_the_learner_sees_of_an_answer_stays(user, word):
    """Strength, counts and mistakes are not the model's: they move as before."""
    other = _point("chat")
    for n, (ok, helped) in enumerate([(True, False), (False, False), (True, True), (True, False)]):
        _answer(user, word, ok, NOW + n * DAY, helped=helped)
        _answer(user, other, ok, NOW + n * DAY, helped=helped, source="quiz")
    names = ("attempts", "correct", "strength", "mistake_weight", "last_mistake_at")
    rows = _rows(user)
    assert [rows["word:pomme"][n] for n in names] == [rows["word:chat"][n] for n in names]


def test_a_forgotten_word_comes_back_the_next_session_day(user, word):
    for n, days in enumerate([0, 3, 15, 60, 200]):
        _answer(user, word, True, NOW + days * DAY, ref=f"r{n}")
    late_evening = datetime(2026, 12, 1, 1, 30, tzinfo=timezone.utc)  # still 30 November
    _answer(user, word, False, late_evening)
    state = _state(word)
    assert state.due_at == _opens(date(2026, 12, 1))
    assert (state.interval_days, state.repetitions) == (1, 0)


@pytest.mark.parametrize("kind", ["grammar", "theme"])
def test_grammar_and_themes_keep_sm2(user, kind):
    point = _point("subjonctif", kind)
    _answer(user, point, True)
    _answer(user, point, True, NOW + DAY)
    state = _state(point)
    assert (state.stability, state.difficulty, state.memory_day) == (None, None, None)
    assert (state.interval_days, state.due_at) == (6, NOW + 7 * DAY)


@pytest.mark.parametrize("source", ["quiz", "flashcard", "dictation", "mini_game", "core_chat"])
def test_other_exercises_keep_todays_rule(user, word, source):
    _answer(user, word, True, source=source)
    state = _state(word)
    assert state.stability is None
    assert (state.interval_days, state.due_at) == (1, NOW + DAY)


def test_a_trap_the_answer_fell_for_keeps_todays_rule(user, word):
    trap = _point("piège", "trap")
    Trap.objects.create(
        point=trap,
        trap_kind="confusable",
        title="t",
        explanation="e",
        pairs=[{"wrong": "poire", "right": "pomme", "lang": "fr"}],
        questions=[],
    )
    attempt = _answer(user, word, False, user_answer="poire", expected_answer="pomme")
    assert {p.key for p in attempt.points.all()} == {"word:pomme", "trap:piège"}
    assert attempt.tested == word
    assert _state(word).stability is not None
    fell = _state(trap)
    assert fell.stability is None and fell.due_at == NOW + DAY


def test_only_the_first_question_of_a_day_moves_the_memory(user, word):
    """As for flashcards. A wrong one later still brings the word back the next day."""
    _answer(user, word, True)
    before = _state(word)
    _answer(user, word, True, NOW + timedelta(hours=1), source="core_followup")
    again = _state(word)
    assert (_memory(again), again.due_at) == (_memory(before), before.due_at)
    assert again.due_at == _opens(TODAY + 2 * DAY)

    _answer(user, word, False, NOW + timedelta(hours=2), source="core_followup")
    wrong = _state(word)
    assert _memory(wrong) == _memory(before)
    assert wrong.due_at == _opens(TODAY + DAY)


def test_other_exercises_do_not_push_a_words_date_away(user, word):
    _answer(user, word, True)
    before = _state(word)
    for n in range(4):
        _answer(user, word, True, NOW + n * DAY, source="dictation")
    after = _state(word)
    assert (_memory(after), after.due_at) == (_memory(before), before.due_at)
    # A mistake there brings it nearer, as it does today.
    _answer(user, word, True, NOW + 5 * DAY)
    assert _state(word).due_at > NOW + 8 * DAY
    _answer(user, word, False, NOW + 6 * DAY, source="dictation")
    assert _state(word).due_at == _opens(TODAY + 7 * DAY)


def test_a_word_practised_elsewhere_starts_from_what_it_reached(user, word):
    for n, days in enumerate([0, 1, 7]):
        _answer(user, word, True, NOW + days * DAY, source="quiz", ref=f"q{n}")
    reached = _state(word)
    assert reached.interval_days == 15
    _answer(user, word, True, NOW + 22 * DAY)
    stability, difficulty = scheduling.from_sm2(15, reached.ease)
    start = scheduling.Memory(stability, difficulty, TODAY + 7 * DAY)
    expected = scheduling.review(
        start, "good", TODAY + 22 * DAY, target=90, seed=f"{user.pk}:word:pomme"
    )
    assert _memory(_state(word)) == expected.memory


def test_the_flashcard_setting_does_not_move_the_session(user, word):
    user.preferences = {"srs_target": 95}
    user.save()
    for n, days in enumerate([0, 2, 13]):
        _answer(user, word, True, NOW + days * DAY, ref=f"a{n}")
    sure = _state(word).due_at
    user.preferences = {"srs_target": 85}
    user.save()
    rebuild_learner_state(user)
    assert _state(word).due_at == sure


# ---------------------------------------------------------------- the ranking


def _old_score(state, now, recent):
    """The ranking before the model, kept as it was."""
    weight = current_mistake_weight(state, now)
    overdue = state.due_at is not None and state.due_at <= now
    point = state.point
    overdue_days = (now - state.due_at) / timedelta(days=1) if overdue else 0
    score = (
        3.0 * min(weight, 3) / 3
        + 2.0 * min(overdue_days, 7) / 7
        + 1.5 * (1 - state.strength)
        + 1.0 * min(max(point.tcf_weight - 1, 0), 1)
        + 0.5 * (1 - min(point.frequency_rank or 3000, 3000) / 3000)
        - (2.0 if point.pk in recent else 0)
    )
    reason = "came_back" if weight >= 0.5 else "due" if overdue else "weak"
    return score, reason


@pytest.mark.parametrize("seed", range(25))
def test_without_the_model_the_order_is_the_old_one(user, seed, monkeypatch):
    rng = random.Random(seed)
    for n in range(40):
        point = _point(
            f"p{n}",
            rng.choice(["word", "grammar"]),
            tcf_weight=rng.choice([1.0, 1.0, 1.5, 2.5]),
            frequency_rank=rng.choice([None, 5, 900, 5000]),
        )
        LearnerPointState.objects.create(
            user=user,
            point=point,
            attempts=3,
            # Few different values, so that there are ties too.
            strength=rng.choice([0.2, 0.5, 0.65, 0.9]),
            mistake_weight=rng.choice([0, 0.1, 0.4, 1, 4]),
            last_mistake_at=rng.choice([None, NOW - 2 * DAY, NOW - 20 * DAY]),
            last_practised_at=NOW - 20 * DAY,
            due_at=rng.choice([None, NOW, NOW + DAY, NOW - DAY / 3, NOW - 4 * DAY, NOW - 30 * DAY]),
        )
    states = list(LearnerPointState.objects.select_related("point"))
    recent = {s.point_id for s in states if rng.random() < 0.2}
    monkeypatch.setattr(ranking, "_recent_target_ids", lambda *a: recent)
    monkeypatch.setattr(ranking, "MAX_RECURRING", 100)

    old = {s.point.key: _old_score(s, NOW, recent) for s in states}
    assert {s.point.key: score_state(s, NOW, recent) for s in states} == old
    chosen = [
        s.point.key
        for s in states
        if current_mistake_weight(s, NOW) >= 0.2 or (s.due_at and s.due_at <= NOW)
    ]
    chosen.sort(key=lambda key: (-old[key][0], key))
    recurring, _ = rank_targets(user, NOW, "B1")
    assert [(t.point.key, t.reason) for t in recurring] == [(k, old[k][1]) for k in chosen]

    due = [s for s in states if s.due_at and s.due_at <= NOW and s.last_mistake_at]
    due.sort(key=lambda s: (-_old_score(s, NOW, set())[0], s.point.key))
    assert [s.point.key for s in review.candidates(user, NOW)] == [s.point.key for s in due]


def _known(user, slug, stability, days_ago, **fields):
    """A word with a memory, whose date came."""
    return LearnerPointState.objects.create(
        user=user,
        point=_point(slug),
        attempts=3,
        last_practised_at=NOW - days_ago * DAY,
        stability=stability,
        difficulty=5.0,
        memory_day=TODAY - days_ago * DAY,
        due_at=_opens(TODAY - DAY),
        **fields,
    )


def test_with_the_model_the_word_most_forgotten_comes_first(user):
    _known(user, "a-solide", 60.0, 61)
    _known(user, "b-fragile", 1.0, 5)
    _known(user, "c-moyen", 10.0, 20)
    recurring, _ = rank_targets(user, NOW, "B1")
    assert [(t.point.key, t.reason) for t in recurring] == [
        ("word:b-fragile", "due"),
        ("word:c-moyen", "due"),
        ("word:a-solide", "due"),
    ]


def test_the_model_weighs_as_much_as_days_did(user):
    """At most as much as a week late, and nothing on the due day."""
    base = 1.5 * 0.5
    on_time = _known(user, "a", 10.0, 10)
    lost = _known(user, "b", 0.5, 300)
    early = _known(user, "c", 100.0, 96)
    late_by_a_week = _known(user, "d", 1.0, 8)
    assert score_state(on_time, NOW)[0] == pytest.approx(base, abs=1e-6)
    assert score_state(early, NOW)[0] == pytest.approx(base)
    assert score_state(lost, NOW)[0] == pytest.approx(base + 2.0)
    assert score_state(late_by_a_week, NOW)[0] == pytest.approx(base + 2.0, abs=0.2)


def _long_known(user):
    """A word the model would leave alone for months, and its state."""
    state = _known(user, "z-connu", 114.0, 114, strength=0.95)
    LearnerPointState.objects.filter(pk=state.pk).update(due_at=_opens(TODAY))
    return state.point


def _ordinary_words(user, now):
    """Four words whose date, the model's own, came the day before."""
    for n, stability in enumerate([4.0, 10.0, 30.0, 90.0]):
        LearnerPointState.objects.create(
            user=user,
            point=_point(f"ordinaire{n}"),
            attempts=3,
            last_mistake_at=NOW - 300 * DAY,  # so that a review holds them too
            last_practised_at=now - (stability + 1) * DAY,
            stability=stability,
            difficulty=5.0,
            memory_day=(now - (stability + 1) * DAY).date(),
            due_at=_opens((now - DAY).date()),
        )


def _is_first(user, point, now):
    recurring, _ = rank_targets(user, now, "B1")
    assert recurring[0].point == point
    assert review.candidates(user, now)[0].point == point


@pytest.mark.parametrize("day", [4, 10, 40, 100])
def test_a_known_word_that_needed_help_does_not_wait_for_the_model(user, day):
    """It was asked for within three days, so it is late from then on."""
    point = _long_known(user)
    LearnerPointState.objects.update(last_mistake_at=NOW - 300 * DAY)
    _answer(user, point, True, helped=True)
    now = NOW + day * DAY
    _ordinary_words(user, now)
    late = min((now - _opens(TODAY + 3 * DAY)) / DAY, 7)
    assert score_state(_state(point), now)[0] == pytest.approx(
        1.5 * 0.05 + 2.0 * late / 7, abs=1e-6
    )
    if day > 4:  # one day late it still gives way to four weak words
        _is_first(user, point, now)


@pytest.mark.parametrize("day", [2, 10, 40, 100])
@pytest.mark.parametrize("asked", [True, False], ids=["in a session", "elsewhere"])
def test_a_known_word_missed_does_not_wait_for_the_model(user, day, asked):
    """The mistake itself weighs less every day; the word is still late."""
    point = _long_known(user)
    if not asked:
        _answer(user, point, True)
    missed_at = NOW if asked else NOW + 20 * DAY
    source = "core_session" if asked else "dictation"
    _answer(user, point, False, missed_at, source=source)
    now = missed_at + day * DAY
    _ordinary_words(user, now)
    _is_first(user, point, now)


def test_a_word_missed_elsewhere_while_it_was_due_counts_its_days(user):
    point = _long_known(user)
    _answer(user, point, False, NOW + 2 * DAY, source="dictation")
    now = NOW + 60 * DAY
    _ordinary_words(user, now)
    _is_first(user, point, now)


def test_once_known_again_the_model_decides_how_late_it_is(user):
    point = _long_known(user)
    _answer(user, point, False, NOW, source="dictation")
    _answer(user, point, True, NOW + DAY)
    state = _state(point)
    now = state.due_at + 5 * DAY
    assert score_state(state, now)[0] < 1.5 * (1 - state.strength) + 0.1


# ---------------------------------------------------------------- the word's flashcard


@pytest.fixture
def lesson():
    topic = Topic.objects.create(name_fr="T", name_en="T", order=1, difficulty_level=1)
    return Lesson.objects.create(topic=topic, type="vocab", title="L", order=1, difficulty=1)


def _card(user, lesson, french, due_in=30, **fields):
    word = Vocabulary.objects.create(lesson=lesson, french=french, english="x")
    fields = {
        "stability": 30.0,
        "difficulty": 5.0,
        "interval_days": 30,
        "last_quality": 5,
        "last_reviewed_at": NOW - 5 * DAY,
        "next_review_at": NOW + due_in * DAY,
        **fields,
    }
    return SRSCard.objects.create(user=user, vocabulary=word, **fields)


def test_a_wrong_answer_makes_the_words_flashcard_due(user, word, lesson):
    card = _card(user, lesson, "La pomme")
    other = _card(user, lesson, "la poire")
    waiting = _card(user, lesson, "la prune", due_in=-1)
    own = SRSCard.objects.create(
        user=user,
        word="une pomme",
        meaning="apple",
        language="fr",
        stability=30.0,
        difficulty=5.0,
        last_quality=5,
        last_reviewed_at=NOW - 5 * DAY,
        next_review_at=NOW + 30 * DAY,
    )
    assert day_plan(user, NOW).cards == [waiting]

    _answer(user, word, False)

    assert set(day_plan(user, NOW).cards) == {waiting, card, own}
    before = {f.attname: getattr(card, f.attname) for f in SRSCard._meta.concrete_fields}
    card.refresh_from_db()
    after = {f.attname: getattr(card, f.attname) for f in SRSCard._meta.concrete_fields}
    assert {name for name in before if before[name] != after[name]} == {"next_review_at"}
    # It is no flashcard answer.
    assert not ReviewLog.with_undone.exists() and not XPTransaction.objects.exists()
    assert day_plan(user, NOW).done == 0
    assert other.next_review_at == SRSCard.objects.get(pk=other.pk).next_review_at


def test_a_right_answer_leaves_the_flashcard_alone(user, word, lesson):
    card = _card(user, lesson, "la pomme")
    _answer(user, word, True)
    _answer(user, word, True, NOW + DAY, helped=True)
    # So does a mistake in another exercise.
    _answer(user, word, False, source="dictation")
    assert SRSCard.objects.get().next_review_at == card.next_review_at


def test_a_word_never_seen_as_a_flashcard_stays_new(user, word, lesson):
    _card(user, lesson, "la pomme", last_reviewed_at=None, stability=None, difficulty=None)
    _answer(user, word, False)
    card = SRSCard.objects.get()
    assert card.last_reviewed_at is None and card.next_review_at == NOW + 30 * DAY


def test_the_day_keeps_its_limit(user, word, lesson):
    for n in range(MAX_PER_DAY + 5):
        _card(user, lesson, f"mot{n}", due_in=-1)
    _card(user, lesson, "la pomme")
    _answer(user, word, False)
    plan = day_plan(user, NOW)
    assert (plan.reviews, plan.new, plan.waiting) == (MAX_PER_DAY, 0, 6)


def test_a_finished_day_stays_finished(user, word, lesson):
    answered = _card(user, lesson, "la poire", due_in=-1)
    _card(user, lesson, "la pomme")
    review_card(user, answered.pk, rating="good", now=NOW)
    assert day_plan(user, NOW).finished
    _answer(user, word, False, NOW + timedelta(hours=1))
    assert day_plan(user, NOW + timedelta(hours=1)).finished
    assert [c.french_text for c in day_plan(user, NOW + DAY).cards] == ["la pomme"]


def test_a_card_answered_today_comes_back_tomorrow(user, word, lesson):
    card = _card(user, lesson, "la pomme", due_in=-1)
    _card(user, lesson, "la poire", due_in=-1)
    review_card(user, card.pk, rating="good", now=NOW)
    _answer(user, word, False, NOW + timedelta(hours=1))
    assert [c.french_text for c in day_plan(user, NOW + timedelta(hours=1)).cards] == ["la poire"]
    assert "la pomme" in [c.french_text for c in day_plan(user, NOW + DAY).cards]


def test_an_answer_sent_twice_asks_once(user, word, lesson):
    _card(user, lesson, "la pomme")
    _answer(user, word, False, ref="once")
    SRSCard.objects.update(next_review_at=NOW + 9 * DAY)
    _answer(user, word, False, ref="once")
    assert SRSCard.objects.get().next_review_at == NOW + 9 * DAY


def test_the_flashcard_is_taken_before_the_state(user, word, lesson):
    """A flashcard review locks its card and then the state: the other way round, two
    answers at once would wait for each other."""
    _card(user, lesson, "la pomme")
    with CaptureQueriesContext(connection) as queries:
        _answer(user, word, False)
    writes = [q["sql"] for q in queries if not q["sql"].startswith("SELECT")]
    card = next(n for n, sql in enumerate(writes) if "progress_srs_cards" in sql)
    state = next(n for n, sql in enumerate(writes) if "core_learner_point_states" in sql)
    assert card < state


def test_a_failure_there_does_not_lose_the_answer(user, word, lesson, monkeypatch):
    def fail(*args, **kwargs):
        raise RuntimeError("boom")

    monkeypatch.setattr("apps.progress.daily.ask_again", fail)
    assert _answer(user, word, False) is not None
    assert _state(word).attempts == 1


# ---------------------------------------------------------------- the same result again


@pytest.mark.parametrize("seed", range(12))
def test_a_rebuild_gives_what_the_answers_gave(user, seed, monkeypatch):
    """Whole histories: every source, answers that come late, answers taken back, points
    converted on the way."""
    # Until the 15th answer it is the app of before: no question names its point.
    sources = attempts.ASKING_SOURCES
    monkeypatch.setattr(attempts, "ASKING_SOURCES", frozenset())
    rng = random.Random(seed)
    points = [_point("a"), _point("b"), _point("p", "trap"), _point("g", "grammar")]
    at, refs = NOW, []
    for n in range(60):
        at += rng.choice([timedelta(minutes=20), timedelta(hours=9), DAY, 6 * DAY])
        ok = rng.random() < 0.65
        source = rng.choice(["core_session", "core_review", "core_followup", "quiz", "flashcard"])
        late = source == "flashcard" and rng.random() < 0.5
        when = at - rng.choice([DAY / 4, 3 * DAY, 10 * DAY]) if late else at
        asked = rng.sample(points, 1 if source.startswith("core") else 2)
        _answer(
            user,
            asked,
            ok,
            when,
            source=source,
            ref=f"r{n}",
            helped=source.startswith("core") and rng.random() < 0.2,
            late=late,
        )
        refs.append((source, f"r{n}"))
        if rng.random() < 0.15:
            source, ref = refs.pop(rng.randrange(len(refs)))
            safe_forget_attempt(user, source=source, source_ref=ref)
        if n == 15:
            monkeypatch.setattr(attempts, "ASKING_SOURCES", sources)
            monkeypatch.setattr(conversion.django_timezone, "now", lambda at=at: at)
            conversion.convert(apps, connection.schema_editor())
            monkeypatch.undo()
            assert LearnerPointState.objects.filter(converted_at=at).exists()
        if n == 20:
            LearnerPointState.objects.filter(point=points[0]).update(cooldown_until=at)
    live = _rows(user)
    assert any(row["converted_at"] for row in live.values())
    assert any(row["stability"] for row in live.values())
    for _ in range(2):
        assert rebuild_learner_state(user) == len(live)
        assert _rows(user) == live
