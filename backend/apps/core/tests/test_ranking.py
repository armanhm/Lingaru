from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.core.learner.ranking import (
    Target,
    missed_points,
    new_trap,
    rank_targets,
    score_state,
)
from apps.core.models import DailySession, LearnerPointState, MapPoint, Trap
from apps.core.sessions.builder import _target_steps

NOW = timezone.now()


def _point(slug, kind="grammar", **kw):
    return MapPoint.objects.create(
        kind=kind, key=f"{kind}:{slug}", label_fr=slug, cefr_level=kw.pop("cefr_level", "B1"), **kw
    )


def _state(user, point, **kw):
    kw.setdefault("attempts", 3)
    return LearnerPointState.objects.create(user=user, point=point, **kw)


def _recurring(user):
    return rank_targets(user, NOW, "B1")[0]


def test_recurrence_outranks_due(user):
    due = _point("a-due")
    bad = _point("z-bad")
    _state(user, due, due_at=NOW - timedelta(days=3), strength=0.5)
    _state(user, bad, mistake_weight=3.0, last_mistake_at=NOW, due_at=NOW + timedelta(days=5))
    targets = _recurring(user)
    assert [t.point for t in targets] == [bad, due]
    assert targets[0].reason == "came_back"
    assert targets[0].times == 3


def test_due_point_is_chosen_with_reason_due(user):
    p = _point("due")
    _state(user, p, due_at=NOW - timedelta(days=2))
    (target,) = _recurring(user)
    assert (target.point, target.reason) == (p, "due")


def test_weak_reason_for_small_mistake_weight(user):
    p = _point("weak")
    _state(user, p, mistake_weight=0.3, last_mistake_at=NOW, due_at=NOW + timedelta(days=4))
    (target,) = _recurring(user)
    assert target.reason == "weak"


def test_cooldown_excludes_point(user):
    p = _point("cool")
    _state(
        user,
        p,
        mistake_weight=3.0,
        last_mistake_at=NOW,
        cooldown_until=NOW + timedelta(days=5),
    )
    assert _recurring(user) == []


def test_recent_target_is_penalised(user):
    # The recent target has the higher raw score and the earlier key: only the penalty flips it.
    old = _point("a-recent")
    fresh = _point("z-fresh")
    _state(user, old, mistake_weight=1.5, last_mistake_at=NOW, strength=0.5)
    _state(user, fresh, mistake_weight=1.0, last_mistake_at=NOW, strength=0.5)
    session = DailySession.objects.create(user=user, date=NOW.date())
    session.targets.set([old])
    assert [t.point for t in _recurring(user)] == [fresh, old]


def test_new_learner_gets_three_new_words(user):
    for n in range(5):
        _point(f"w{n}", kind="word", frequency_rank=n)
    recurring, words = rank_targets(user, NOW, "B1")
    assert recurring == []
    assert [t.point.key for t in words] == ["word:w0", "word:w1", "word:w2"]
    assert {t.reason for t in words} == {"new_word"}


def test_cooldown_only_row_counts_as_seen(user):
    seen = _point("seen", kind="word", frequency_rank=1)
    _point("other", kind="word", frequency_rank=2)
    _state(user, seen, attempts=0, cooldown_until=NOW + timedelta(days=3))
    _, words = rank_targets(user, NOW, "B1")
    assert [t.point.key for t in words] == ["word:other"]


def _queries(user, n):
    for i in range(n):
        p = _point(f"q{n}-{i}", kind="word" if i % 2 else "grammar", frequency_rank=i)
        _state(user, p, mistake_weight=1.0, last_mistake_at=NOW)
    with CaptureQueriesContext(connection) as ctx:
        rank_targets(user, NOW, "B1")
    return len(ctx)


def test_query_count_is_flat(user):
    few = _queries(user, 3)
    many = _queries(user, 30)
    assert few <= 4 and many <= 4


def test_step_text_names_reasons(user):
    a, b, c = _point("etre"), _point("aller"), _point("connaitre")
    recurring = [
        Target(a, "came_back", 3),
        Target(b, "due", 0),
        Target(c, "weak", 0),
    ]
    steps = _target_steps(recurring, [])
    assert (
        steps[0]
        == "Chose 3 to practise: etre (came back 3 times), aller (due for review), connaitre (still weak)"
    )
    one = _target_steps([Target(a, "came_back", 1)], [])
    assert one[0] == "Chose 1 to practise: etre (came back 1 time)"
    assert _target_steps([], [])[0] == "No recurring mistakes yet"


def test_single_mistake_yesterday_came_back_once(user):
    p = _point("yesterday")
    _state(
        user,
        p,
        mistake_weight=1.0,
        last_mistake_at=NOW - timedelta(days=1),
        due_at=NOW + timedelta(days=3),
    )
    (target,) = _recurring(user)
    assert (target.reason, target.times) == ("came_back", 1)


def test_score_state_matches_the_old_ranking(user):
    # Slice 3a's formula, by hand: 3 * 3/3 + 1.5 * (1 - 0.5) = 3.75; 2 * 7/7 + 1.5 * 0.5 = 2.75.
    bad = _point("bad")
    due = _point("due")
    weak = _point("weak")
    bad_state = _state(user, bad, mistake_weight=3.0, last_mistake_at=NOW, strength=0.5, due_at=NOW)
    due_state = _state(user, due, due_at=NOW - timedelta(days=9), strength=0.5)
    weak_state = _state(user, weak, mistake_weight=0.3, last_mistake_at=NOW, strength=0.5)
    assert score_state(bad_state, NOW) == (pytest.approx(3.75), "came_back")
    assert score_state(bad_state, NOW, {bad.pk}) == (pytest.approx(1.75), "came_back")
    assert score_state(due_state, NOW) == (pytest.approx(2.75), "due")
    assert score_state(weak_state, NOW) == (pytest.approx(1.05), "weak")
    assert [t.point for t in _recurring(user)] == [bad, due, weak]


def _trap(slug, kind="false_friend", level="A2", active=True, wrong=None):
    point = MapPoint.objects.create(
        kind="trap", key=f"trap:{slug}", label_fr=slug, label_en=f"{slug} title", cefr_level=level
    )
    question = {
        "kind": "short",
        "prompt": f"Fill the gap for {slug}",
        "correct": "x",
        "accept": ["x"],
        "explanation": "e",
    }
    return Trap.objects.create(
        point=point,
        trap_kind=kind,
        title=f"{slug} title",
        explanation="e",
        pairs=[{"wrong": wrong or slug, "right": "right", "lang": "fr"}],
        questions=[question],
        active=active,
    )


def test_trap_with_mistakes_comes_back_like_a_word(user):
    trap = _trap("actuellement")
    gone = _trap("gone", active=False)
    _state(user, trap.point, mistake_weight=2.0, last_mistake_at=NOW)
    _state(user, gone.point, mistake_weight=3.0, last_mistake_at=NOW)
    (target,) = _recurring(user)
    assert (target.point, target.reason, target.times) == (trap.point, "came_back", 2)


def _new_trap(user, level="A2", seed="s"):
    target = new_trap(user, NOW, level, seed)
    return None if target is None else target.point.key


def test_new_trap_respects_level_and_unseen(user):
    met = _trap("met", level="A1")
    _state(user, met.point, attempts=0, cooldown_until=NOW + timedelta(days=3))
    _trap("hard", level="B2")
    _trap("gone", level="A1", active=False)
    assert _new_trap(user) is None
    _trap("easy", level="A1")
    target = new_trap(user, NOW, "A2", "s")
    assert (target.point.key, target.reason) == ("trap:easy", "new_trap")
    assert _new_trap(user, level="B2", seed="s") in {"trap:easy", "trap:hard"}


def test_new_trap_prefers_the_least_met_kind(user):
    for slug, kind in [("f1", "false_friend"), ("f2", "false_friend"), ("c1", "confusable")]:
        _state(user, _trap(slug, kind).point, mistake_weight=1.0, last_mistake_at=NOW)
    _trap("f3", "false_friend")
    _trap("c2", "confusable")
    _trap("s1", "structure")
    assert _new_trap(user) == "trap:s1"
    # With structure met too, confusable (1 met) beats false_friend (2 met).
    _state(user, MapPoint.objects.get(key="trap:s1"), attempts=1)
    assert _new_trap(user) == "trap:c2"


def test_new_trap_ties_go_false_friend_then_confusable_then_structure(user):
    _trap("s1", "structure")
    _trap("c1", "confusable")
    assert _new_trap(user) == "trap:c1"
    _trap("f1", "false_friend")
    assert _new_trap(user) == "trap:f1"


def test_new_trap_is_stable_for_a_seed(user):
    for n in range(10):
        _trap(f"f{n}")
    assert len({_new_trap(user, seed="7:2026-06-01") for _ in range(5)}) == 1
    assert len({_new_trap(user, seed=f"7:2026-06-{day:02}") for day in range(1, 29)}) > 1


def test_new_trap_reads_a_fixed_number_of_queries(user):
    for n in range(12):
        _trap(f"t{n}", kind=("false_friend", "confusable", "structure")[n % 3])
        if n % 2:
            _state(user, MapPoint.objects.get(key=f"trap:t{n}"), attempts=1)
    with CaptureQueriesContext(connection) as ctx:
        new_trap(user, NOW, "B2", "s")
    assert len(ctx) <= 2


# --- missed_points: what the tutor of the chat is told (#127) ---------------------------


def _missed(user, point, weight, days=0, **kw):
    return _state(
        user, point, mistake_weight=weight, last_mistake_at=NOW - timedelta(days=days), **kw
    )


def test_missed_points_come_heaviest_first_then_by_key_three_at_most(user):
    light, heavy, b, a = _point("light"), _point("z-heavy", kind="word"), _point("b"), _point("a")
    _missed(user, light, 1.0)
    _missed(user, b, 2.0)
    _missed(user, a, 2.0)
    _missed(user, heavy, 3.0)
    assert missed_points(user, NOW) == [heavy, a, b]


def test_a_missed_point_weighs_what_it_weighs_today(user):
    old, new = _point("a-old"), _point("z-new")
    _missed(user, old, 3.0, days=28)  # 0.75 today
    _missed(user, new, 1.0)
    assert missed_points(user, NOW) == [new, old]


def test_a_point_missed_too_long_ago_is_left_out(user):
    edge, gone = _point("edge"), _point("gone")
    _missed(user, edge, 1.0, days=14)  # exactly CAME_BACK_MIN_WEIGHT
    _missed(user, gone, 1.0, days=15)
    _state(user, _point("due"), due_at=NOW - timedelta(days=9))
    assert missed_points(user, NOW) == [edge]


def test_a_missed_point_is_named_during_its_cooldown(user):
    point = _point("cool")
    _missed(user, point, 1.0, cooldown_until=NOW + timedelta(days=5))
    assert missed_points(user, NOW) == [point]


def test_missed_points_are_words_grammar_and_active_traps_of_this_learner(user):
    trap, gone = _trap("actuellement"), _trap("gone", active=False)
    _missed(user, trap.point, 1.0)
    _missed(user, gone.point, 3.0)
    _missed(user, _point("theme", kind="theme"), 3.0)
    other = get_user_model().objects.create_user("other", "other@example.com", "x")
    _missed(other, _point("not-mine"), 3.0)
    assert missed_points(user, NOW) == [trap.point]


def test_missed_points_take_one_query(user, django_assert_num_queries):
    for n in range(5):
        _missed(user, _point(f"p{n}"), 1.0)
    with django_assert_num_queries(1):
        assert [p.label_fr for p in missed_points(user, NOW)] == ["p0", "p1", "p2"]
