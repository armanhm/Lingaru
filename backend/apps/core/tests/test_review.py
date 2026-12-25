from datetime import timedelta
from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.content.models import Lesson, Question, Topic
from apps.core.learner.feedback import COOLDOWN_DAYS, InvalidFeedback
from apps.core.learner.ranking import score_state
from apps.core.map_builder import build_map
from apps.core.models import Attempt, DailySession, LearnerPointState, MapPoint, ReviewSession, Trap
from apps.core.sessions import review
from apps.core.sessions.builder import session_date
from apps.grammar.models import GrammarCategory, GrammarDrillItem, GrammarTopic

User = get_user_model()


@pytest.fixture
def user(db):
    return User.objects.create_user(
        username="rev",
        email="rev@example.com",
        password="pw12345!x",
        target_language="fr",
    )


@pytest.fixture
def lesson(db):
    topic = Topic.objects.create(name_fr="t", name_en="t", order=1, difficulty_level=1)
    return Lesson.objects.create(topic=topic, type="vocab", title="l", order=1, difficulty=2)


@pytest.fixture
def category(db):
    return GrammarCategory.objects.create(name="c", slug="c")


def _point(kind, slug, **kw):
    kw.setdefault("label_fr", slug)
    return MapPoint.objects.create(kind=kind, key=f"{kind}:{slug}", cefr_level="A2", **kw)


def _grammar(category, slug, prompts=("Il ___",), drill_type="fill_blank"):
    topic = GrammarTopic.objects.create(category=category, title=slug, slug=slug, explanation="x")
    for prompt in prompts:
        GrammarDrillItem.objects.create(
            topic=topic, type=drill_type, prompt=prompt, correct_answer="est"
        )
    return _point("grammar", slug, grammar_topic=topic)


def _trap(slug, active=True, wrong=None):
    point = _point("trap", slug)
    Trap.objects.create(
        point=point,
        trap_kind="false_friend",
        title=f"{slug} title",
        explanation="e",
        pairs=[{"wrong": wrong or slug, "right": "right", "lang": "fr"}],
        questions=[
            {
                "kind": "mcq",
                "prompt": f"{slug} question",
                "options": ["a", "b"],
                "correct": "a",
                "explanation": "approved",
            }
        ],
        active=active,
    )
    return point


def _state(user, point, *, mistake=False, due=-1, now=None, **kw):
    """A practised state due `due` days from now; `mistake` adds a recent mistake."""
    now = now or timezone.now()
    kw.setdefault("attempts", 1)
    if mistake:
        kw.setdefault("mistake_weight", 1.0)
        kw.setdefault("last_mistake_at", now - timedelta(hours=1))
    return LearnerPointState.objects.create(
        user=user, point=point, due_at=now + timedelta(days=due), **kw
    )


def _taught(user, *points, days_ago=1):
    session = DailySession.objects.create(
        user=user,
        date=session_date(user) - timedelta(days=days_ago),
        status="fallback",
        items=[],
    )
    session.targets.add(*points)
    return session


def _keys(states):
    return [s.point.key for s in states]


# ---------------------------------------------------------------- candidates


def test_candidates_are_due_mistakes_and_taught_words(user, category):
    now = timezone.now()
    passing = _point("word", "passing", label_en="passing")
    taught = _point("word", "taught", label_en="taught")
    wrong_grammar = _grammar(category, "wrong")
    taught_grammar = _grammar(category, "taught-g")
    cooling = _point("word", "cooling", label_en="cooling")
    gone = _trap("gone", active=False)
    later = _point("word", "later", label_en="later")
    taught_trap = _trap("taught-trap")
    theme = _point("theme", "theme")
    _state(user, passing)
    _state(user, taught)
    _state(user, wrong_grammar, mistake=True)
    _state(user, taught_grammar)
    _state(user, cooling, mistake=True, cooldown_until=now + timedelta(days=3))
    _state(user, gone, mistake=True)
    _state(user, later, mistake=True, due=2)
    _state(user, taught_trap)
    _state(user, theme, mistake=True)
    _taught(user, taught, taught_grammar, taught_trap)
    keys = set(_keys(review.candidates(user, now)))
    assert keys == {"word:taught", "grammar:wrong", "trap:taught-trap"}


def test_candidates_ignore_another_learners_sessions(user):
    other = User.objects.create_user(
        username="other", email="o@example.com", password="pw12345!x", target_language="fr"
    )
    word = _point("word", "w", label_en="w")
    _state(user, word)
    _taught(other, word)
    assert review.candidates(user, timezone.now()) == []


def test_candidates_follow_score_order(user):
    now = timezone.now()
    states = [
        _state(user, _point("word", "b-tie"), mistake=True, now=now),
        _state(user, _point("word", "a-tie"), mistake=True, now=now),
        _state(user, _point("word", "heavy"), mistake=True, mistake_weight=3.0, now=now),
        _state(user, _point("word", "overdue"), mistake=True, due=-5, now=now),
        _state(user, _point("word", "weak"), mistake=True, strength=0.1, now=now),
    ]
    expected = sorted(states, key=lambda s: (-score_state(s, now)[0], s.point.key))
    got = review.candidates(user, now)
    assert _keys(got) == _keys(expected)
    assert _keys(got).index("word:a-tie") == _keys(got).index("word:b-tie") - 1
    assert _keys(got)[0] == "word:heavy"


# ---------------------------------------------------------------- buildable


def test_buildable_picks_drill_question_translation_or_trap(user, category, lesson):
    grammar = _grammar(category, "g", prompts=("Premier ___", "Second ___"))
    asked = _point("word", "chat", label_en="cat")
    Question.objects.create(
        lesson=lesson, type="fill_blank", prompt="Un ___ noir", correct_answer="chat", difficulty=1
    )
    Question.objects.create(
        lesson=lesson, type="fill_blank", prompt="Un autre ___", correct_answer="chat", difficulty=1
    )
    glossed = _point("word", "adopter", label_fr="adopter", label_en="to pass/adopt")
    trap = _trap("librairie")
    gone = _trap("gone", active=False)
    empty = _grammar(category, "empty", prompts=())
    built = review.buildable([grammar, asked, glossed, trap, gone, empty])
    assert set(built) == {grammar.pk, asked.pk, glossed.pk, trap.pk}
    assert built[grammar.pk]["prompt"] == "Premier ___"
    assert built[grammar.pk]["points"] == ["grammar:g"]
    assert built[asked.pk]["prompt"] == "Un ___ noir"
    assert built[asked.pk]["points"] == ["word:chat"]
    translation = built[glossed.pk]
    assert translation["kind"] == "short"
    assert translation["prompt"] == "Translate: adopter"
    assert translation["correct"] == "to pass/adopt"
    assert {"adopt", "to pass", "pass"} <= set(translation["accept"])
    assert (translation["skill"], translation["points"]) == ("reading", ["word:adopter"])
    assert built[trap.pk]["prompt"] == "librairie question"
    assert built[trap.pk]["trap_title"] == "librairie title"
    assert built[trap.pk]["points"] == ["trap:librairie"]
    assert all(item["spot"] is True for item in built.values())


def test_word_without_label_or_question_is_skipped(user, lesson):
    bare = _point("word", "nu")
    Question.objects.create(
        lesson=lesson, type="fill_blank", prompt="Autre ___", correct_answer="autre", difficulty=1
    )
    assert review.buildable([bare]) == {}


def _many_points(category, lesson, n):
    points = []
    for i in range(n):
        if i % 3 == 0:
            points.append(_grammar(category, f"g{i}", prompts=(f"G{i} ___",)))
        elif i % 3 == 1:
            word = _point("word", f"mot{i}", label_en=f"word {i}")
            if i % 2:
                Question.objects.create(
                    lesson=lesson,
                    type="fill_blank",
                    prompt=f"Q{i}",
                    correct_answer=f"mot{i}",
                    difficulty=1,
                )
            points.append(word)
        else:
            points.append(_trap(f"trap{i}"))
    return points


def test_buildable_uses_a_fixed_number_of_queries(user, category, lesson):
    many = _many_points(category, lesson, 30)
    few = many[:3]
    with CaptureQueriesContext(connection) as small:
        assert len(review.buildable(few)) == 3
    with CaptureQueriesContext(connection) as large:
        assert len(review.buildable(many)) == 30
    assert len(large) == len(small) <= 4


def test_due_summary_counts_only_buildable_points(user, category):
    now = timezone.now()
    _state(user, _point("word", "ok", label_en="fine"), mistake=True)
    _state(user, _point("word", "nothing"), mistake=True)  # no label, no question
    _state(user, _trap("gone", active=False), mistake=True)
    _state(user, _grammar(category, "nodrill", prompts=()), mistake=True)
    soon = _state(user, _point("word", "soon", label_en="soon"), mistake=True, due=2, now=now)
    _state(user, _point("word", "passing", label_en="x"), due=1)  # not eligible
    summary = review.due_summary(user, now)
    assert summary == {
        "due": 1,
        "next_due_at": soon.due_at.isoformat(),
        "has_practised": True,
        "open_review_id": None,
    }
    started = review.start_review(user, "due")
    assert len(started.items) == 1
    assert review.due_summary(user, now)["open_review_id"] == started.id


def test_next_due_at_is_when_a_buildable_point_falls_due(user):
    now = timezone.now()
    _state(user, _point("word", "nu"), mistake=True, due=1, now=now)  # nothing to ask
    later = _state(user, _point("word", "chat", label_en="cat"), mistake=True, due=3, now=now)
    assert review.due_summary(user, now)["next_due_at"] == later.due_at.isoformat()
    LearnerPointState.objects.filter(pk=later.pk).delete()
    assert review.due_summary(user, now)["next_due_at"] is None


def test_due_summary_without_practised_points(user):
    assert review.due_summary(user, timezone.now()) == {
        "due": 0,
        "next_due_at": None,
        "has_practised": False,
        "open_review_id": None,
    }


# ---------------------------------------------------------------- starting


def test_start_builds_at_most_eight_unique_items_with_steps(user, category):
    now = timezone.now()
    first = _grammar(category, "g1", prompts=("Meme question",))
    second = _grammar(category, "g2", prompts=("Meme question",))
    _state(user, first, mistake=True, mistake_weight=2.0, now=now)
    _state(user, second, mistake=True, mistake_weight=2.0, now=now)
    trap_one = _trap("librairie")
    trap_two = _trap("actuellement")
    _state(user, trap_one, mistake=True, now=now)
    _state(user, trap_two, mistake=True, now=now)
    lure = _point("word", "librairie", label_en="bookshop")
    words = [_point("word", f"w{n}", label_en=f"word {n}") for n in range(6)]
    for word in [lure, *words]:
        _state(user, word, now=now)
    _taught(user, lure, *words)

    started = review.start_review(user, "due")

    assert started.mode == "due"
    assert started.date == session_date(user)
    assert [i["id"] for i in started.items] == [f"q{n}" for n in range(1, 9)]
    prompts = [i["prompt"] for i in started.items]
    assert len(set(prompts)) == 8
    assert prompts[:3] == ["Meme question", "actuellement question", "librairie question"]
    assert prompts[3:] == [f"Translate: w{n}" for n in range(5)]
    assert "Translate: librairie" not in prompts
    # 11 due points a question exists for, as Today's line counts them; 8 fit the review.
    assert review.due_summary(user, now)["due"] == 11
    assert started.due_found == 11
    assert started.steps == [
        "Found 11 due points, practising 8",
        "3 came back from your mistakes",
        "2 traps to practise again",
    ]


def test_steps_leave_out_empty_counts_and_say_one_point(user):
    word = _point("word", "seul", label_en="alone")
    _state(user, word)
    _taught(user, word)
    started = review.start_review(user, "due")
    assert started.steps == ["Found 1 due point"]
    assert started.due_found == 1


def test_weakest_review_has_no_due_count(user):
    word = _point("word", "faible", label_en="weak")
    _state(user, word, due=3)
    assert review.start_review(user, "weakest").due_found is None


def test_start_resumes_same_day_and_builds_new_next_day(user):
    words = [_point("word", f"w{n}", label_en=f"word {n}") for n in range(3)]
    for word in words:
        _state(user, word, mistake=True)
    yesterday = ReviewSession.objects.create(
        user=user,
        date=session_date(user) - timedelta(days=1),
        mode="due",
        items=[{"id": "q1", "kind": "short", "prompt": "x", "correct": "x"}],
    )
    started = review.start_review(user, "due")
    assert started.id != yesterday.id
    assert started.date == session_date(user)
    assert review.start_review(user, "weakest").id == started.id
    assert ReviewSession.objects.count() == 2

    # A finished review is not resumed: whatever is still due makes a new one.
    started.answers = {i["id"]: {"correct": True} for i in started.items}
    started.save()
    again = review.start_review(user, "due")
    assert again.id not in (started.id, yesterday.id)


def test_weakest_mode_uses_practised_points_not_due(user):
    weak = _point("word", "faible", label_en="weak")
    strong = _point("word", "fort", label_en="strong")
    cooling = _point("word", "froid", label_en="cold")
    unknown = _point("word", "nouveau", label_en="new")
    _state(user, strong, due=5, strength=0.9)
    _state(user, weak, due=5, strength=0.1)
    _state(user, cooling, due=5, strength=0.0, cooldown_until=timezone.now() + timedelta(days=2))
    _state(user, unknown, due=5, strength=0.0, attempts=0)
    with pytest.raises(review.NothingToReview):
        review.start_review(user, "due")
    started = review.start_review(user, "weakest")
    assert started.mode == "weakest"
    assert [i["points"] for i in started.items] == [["word:faible"], ["word:fort"]]
    assert started.steps == ["Picked your 2 weakest points"]


def test_weakest_breaks_strength_ties_by_mistake_weight(user):
    light = _point("word", "leger", label_en="light")
    heavy = _point("word", "lourd", label_en="heavy")
    _state(user, light, due=5, strength=0.3, mistake_weight=0.5)
    _state(user, heavy, due=5, strength=0.3, mistake_weight=2.0)
    started = review.start_review(user, "weakest")
    assert [i["points"] for i in started.items] == [["word:lourd"], ["word:leger"]]


def test_nothing_to_review_raises(user):
    _state(user, _point("word", "nu"), mistake=True)  # nothing can be built for it
    for mode in ("due", "weakest"):
        with pytest.raises(review.NothingToReview):
            review.start_review(user, mode)
    assert not ReviewSession.objects.exists()


def test_bad_mode_raises(user):
    with pytest.raises(ValueError):
        review.start_review(user, "random")


# ---------------------------------------------------------------- answering


def _review_of(user, *points):
    for point in points:
        _state(user, point, mistake=True)
    return review.start_review(user, "due")


def test_answer_records_core_review_attempt_and_moves_due_date(user):
    right = _point("word", "chat", label_en="cat")
    wrong = _point("word", "chien", label_en="dog")
    started = _review_of(user, right, wrong)
    before = {s.point_id: s.due_at for s in LearnerPointState.objects.all()}
    by_point = {i["points"][0]: i["id"] for i in started.items}
    now = timezone.now()

    _, result = review.answer_review_item(started.id, user, by_point["word:chat"], "the cat")
    assert result == {
        "given": "the cat",
        "correct": True,
        "expected": "cat",
        "explanation": "",
        "helped": False,
    }
    review.answer_review_item(started.id, user, by_point["word:chien"], "cat")

    attempts = Attempt.objects.filter(source="core_review").order_by("source_ref")
    assert [(a.source_ref, a.is_correct) for a in attempts] == sorted(
        [
            (f"review:{started.id}:{by_point['word:chat']}", True),
            (f"review:{started.id}:{by_point['word:chien']}", False),
        ]
    )
    assert attempts[0].skill == "reading"
    right_state = LearnerPointState.objects.get(point=right)
    wrong_state = LearnerPointState.objects.get(point=wrong)
    assert right_state.due_at > max(before[right.pk], now)
    assert now < wrong_state.due_at <= now + timedelta(days=1, minutes=1)
    assert wrong_state.attempts == 2


def test_answer_result_carries_the_trap_title(user):
    started = _review_of(user, _trap("librairie"))
    _, result = review.answer_review_item(started.id, user, "q1", "b")
    assert result["correct"] is False
    assert result["trap_title"] == "librairie title"
    assert result["explanation"] == "approved"


def test_repeated_answer_returns_first_result(user):
    started = _review_of(user, _point("word", "chat", label_en="cat"))
    _, first = review.answer_review_item(started.id, user, "q1", "dog")
    session, again = review.answer_review_item(started.id, user, "q1", "cat")
    assert again == first
    assert again["correct"] is False
    assert session.answers == {"q1": first}
    assert Attempt.objects.filter(source="core_review").count() == 1


def test_answer_errors(user):
    started = _review_of(user, _point("word", "chat", label_en="cat"))
    other = User.objects.create_user(
        username="o2", email="o2@example.com", password="pw12345!x", target_language="fr"
    )
    with pytest.raises(review.UnknownReview):
        review.answer_review_item(started.id, other, "q1", "cat")
    with pytest.raises(review.UnknownItem):
        review.answer_review_item(started.id, user, "q9", "cat")
    with pytest.raises(review.InvalidAnswer):
        review.answer_review_item(started.id, user, "q1", "  ")
    assert not Attempt.objects.exists()


# ---------------------------------------------------------------- spotting


def test_wrong_answers_to_built_items_skip_the_drill_lookup(user, category, lesson):
    grammar = _grammar(category, "g", prompts=("Il ___",))
    asked = _point("word", "chat")
    Question.objects.create(
        lesson=lesson, type="fill_blank", prompt="Un ___ noir", correct_answer="chat", difficulty=1
    )
    started = _review_of(user, grammar, asked, _point("word", "chien", label_en="dog"), _trap("t"))
    assert len(started.items) == 4
    assert all(item["spot"] is True for item in started.items)
    with mock.patch(
        "apps.core.sessions.today.unspotted_drill_answers", side_effect=AssertionError
    ) as lookup:
        for item in started.items:
            review.answer_review_item(started.id, user, item["id"], "zzz")
    lookup.assert_not_called()
    assert Attempt.objects.filter(source="core_review", is_correct=False).count() == 4


@pytest.fixture
def shipped_traps(db, tmp_path):
    cache.clear()
    build_map(csv_path=tmp_path / "no-words.csv")
    yield
    cache.clear()


# kind: (prompt, correct answer, a wrong answer that spotting alone would blame)
UNSPOTTED = {
    "error_detect": ("Je leurs ai parlé hier", "leurs", "leur"),
    "reorder": (
        "donné / leur / clés / Je / leurs / ai",
        "Je leur ai donné leurs clés",
        "Je leurs ai donné leur clés",
    ),
}


@pytest.mark.parametrize(
    ("drill_type", "data", "spotted"),
    [
        ("error_detect", "error_detect", False),
        ("reorder", "reorder", False),
        ("fill_blank", "error_detect", True),
        ("fill_blank", "reorder", True),
    ],
)
def test_review_items_from_drills_carry_their_spot_flag(
    shipped_traps, user, category, drill_type, data, spotted
):
    prompt, correct, wrong = UNSPOTTED[data]
    topic = GrammarTopic.objects.create(category=category, title="L", slug="l", explanation="x")
    GrammarDrillItem.objects.create(
        topic=topic, type=drill_type, prompt=prompt, correct_answer=correct
    )
    started = _review_of(user, _point("grammar", "leur", grammar_topic=topic))
    assert started.items[0].get("spot", True) is spotted
    review.answer_review_item(started.id, user, "q1", wrong)
    attempt = Attempt.objects.get(source="core_review")
    assert attempt.is_correct is False
    traps = list(attempt.points.filter(kind="trap").values_list("key", flat=True))
    assert traps == (["trap:cf-leur-leurs"] if spotted else [])


@pytest.mark.parametrize(
    ("drill_type", "data", "spotted"),
    [("error_detect", "error_detect", False), ("fill_blank", "error_detect", True)],
)
def test_review_item_without_the_flag_looks_the_drill_up(
    shipped_traps, user, category, drill_type, data, spotted
):
    prompt, correct, wrong = UNSPOTTED[data]
    topic = GrammarTopic.objects.create(category=category, title="L", slug="l", explanation="x")
    GrammarDrillItem.objects.create(
        topic=topic, type=drill_type, prompt=prompt, correct_answer=correct
    )
    item = {"id": "q1", "kind": "short", "prompt": prompt, "correct": correct, "points": []}
    started = ReviewSession.objects.create(
        user=user, date=session_date(user), mode="due", items=[item]
    )
    review.answer_review_item(started.id, user, "q1", wrong)
    attempt = Attempt.objects.get(source="core_review")
    assert attempt.points.filter(kind="trap").exists() is spotted


# ---------------------------------------------------------------- feedback


def test_not_useful_cools_down_and_undoes_exactly(user):
    word = _point("word", "chat", label_en="cat")
    started = _review_of(user, word)
    with pytest.raises(InvalidFeedback):
        review.review_feedback(started.id, user, "q1", True)
    review.answer_review_item(started.id, user, "q1", "cat")
    previous = timezone.now() + timedelta(days=1)
    LearnerPointState.objects.filter(point=word).update(cooldown_until=previous)

    assert review.review_feedback(started.id, user, "q1", True) == {"not_useful": ["q1"]}
    assert review.review_feedback(started.id, user, "q1", True) == {"not_useful": ["q1"]}
    cooled = LearnerPointState.objects.get(point=word).cooldown_until
    expected = timezone.now() + timedelta(days=COOLDOWN_DAYS)
    assert abs((cooled - expected).total_seconds()) < 60
    later = timezone.now() + timedelta(days=COOLDOWN_DAYS - 1)
    LearnerPointState.objects.filter(point=word).update(due_at=timezone.now())
    assert review.candidates(user, later) == []

    assert review.review_feedback(started.id, user, "q1", False) == {"not_useful": []}
    assert LearnerPointState.objects.get(point=word).cooldown_until == previous
    assert ReviewSession.objects.get(pk=started.pk).feedback["cooled"] == {}


def test_not_useful_cools_a_trap(user):
    trap = _trap("librairie")
    started = _review_of(user, trap)
    review.answer_review_item(started.id, user, "q1", "a")
    review.review_feedback(started.id, user, "q1", True)
    assert LearnerPointState.objects.get(point=trap).cooldown_until > timezone.now()


def test_feedback_on_another_learners_review(user):
    started = _review_of(user, _point("word", "chat", label_en="cat"))
    other = User.objects.create_user(
        username="o3", email="o3@example.com", password="pw12345!x", target_language="fr"
    )
    with pytest.raises(review.UnknownReview):
        review.review_feedback(started.id, other, "q1", True)


# ---------------------------------------------------------------- questions from a video


def _video_question(lesson, answer):
    return Question.objects.create(
        lesson=lesson,
        type="mcq",
        prompt="Que voit-on dans la vidéo ?",
        correct_answer=answer,
        wrong_answers=["le chien", "la vache"],
        difficulty=2,
        source="video",
    )


def test_a_word_missed_on_a_video_question_is_reviewed_by_its_translation(user, lesson):
    _state(user, _point("word", "chat", label_en="cat"), mistake=True)
    _video_question(lesson, "chat")
    items = review.start_review(user, "due").items
    assert [(i["prompt"], i["correct"]) for i in items] == [("Translate: chat", "cat")]


def test_a_word_with_only_a_video_question_is_not_shown_as_waiting(user, lesson):
    _state(user, _point("word", "chat"), mistake=True)
    _state(user, _point("word", "chien"), mistake=True, due=2)
    _video_question(lesson, "chat")
    _video_question(lesson, "chien")
    line = review.due_summary(user, timezone.now())
    assert line == {
        "due": 0,
        "next_due_at": None,
        "has_practised": False,
        "open_review_id": None,
    }
    for mode in review.MODES:
        with pytest.raises(review.NothingToReview):
            review.start_review(user, mode)
