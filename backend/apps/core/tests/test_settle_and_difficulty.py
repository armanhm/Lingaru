from datetime import date, datetime, timedelta
from datetime import timezone as dt_tz
from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.core.learner.difficulty import (
    apply_difficulty_signal,
    effective_level,
    session_signal,
)
from apps.core.learner.settle import settle_previous
from apps.core.models import DailySession, LearnerProfile, TopicInterest
from apps.core.sessions.builder import build_session, session_date
from apps.discover.models import DiscoverCard

User = get_user_model()

AI = "apps.core.sessions.builder.write_items_with_ai"
WEATHER = "apps.core.sessions.builder.fetch_forecast"
ITEMS = [
    {"id": f"q{n}", "kind": "true_false", "prompt": f"p{n}", "correct": True} for n in range(8)
]
TODAY = date(2026, 6, 10)


@pytest.fixture(autouse=True)
def _clean(db):
    cache.clear()
    yield
    cache.clear()


def _user(name="s", **kw):
    kw.setdefault("proficiency_level", "B1")
    return User.objects.create_user(
        username=name,
        email=f"{name}@example.com",
        password="pw12345!x",
        target_language="fr",
        **kw,
    )


def _card(topic="sports"):
    return DiscoverCard.objects.create(
        type="news", language="fr", title="t", topic=topic, content_json={}
    )


def _session(user, day=date(2026, 6, 9), topic="sports", answered=8, correct=8, **kw):
    items = [{"id": f"q{n}", "kind": "true_false", "prompt": f"p{n}"} for n in range(8)]
    answers = {f"q{n}": {"correct": n < correct} for n in range(answered)}
    return DailySession.objects.create(
        user=user, date=day, items=items, answers=answers, article=_card(topic), **kw
    )


def _weight(user, topic):
    return TopicInterest.objects.get(user=user, topic=topic).weight


def _profile(user):
    return LearnerProfile.objects.get(user=user)


def test_finished_session_raises_topic():
    user = _user()
    s = _session(user)
    settle_previous(user, TODAY)
    assert _weight(user, "sports") == pytest.approx(0.6)
    s.refresh_from_db()
    assert s.settled


def test_opened_unanswered_lowers_topic():
    user = _user()
    _session(user, answered=0, last_opened_at=datetime(2026, 6, 9, 8, tzinfo=dt_tz.utc))
    settle_previous(user, TODAY)
    assert _weight(user, "sports") == pytest.approx(0.45)


def test_session_only_seen_on_the_dashboard_changes_nothing():
    """A widget GET does not stamp last_opened_at, so settling gives no -0.05 (Ruling 6)."""
    user = _user()
    _card("sports")
    client = APIClient()
    client.force_authenticate(user=user)
    with patch(AI) as ai, patch(WEATHER, return_value=None):
        assert client.get("/api/core/today/").status_code == 200
    ai.assert_not_called()
    session = DailySession.objects.get(user=user)
    assert session.last_opened_at is None
    assert session.answers == {}
    settle_previous(user, session_date(user) + timedelta(days=1))
    session.refresh_from_db()
    assert session.settled
    assert not TopicInterest.objects.filter(user=user).exists()


def test_never_opened_changes_nothing():
    user = _user()
    s = _session(user, answered=0)
    assert settle_previous(user, TODAY) == []
    assert not TopicInterest.objects.filter(user=user).exists()
    s.refresh_from_db()
    assert s.settled


def test_partly_answered_changes_nothing():
    user = _user()
    _session(user, answered=4, last_opened_at=datetime(2026, 6, 9, 8, tzinfo=dt_tz.utc))
    settle_previous(user, TODAY)
    assert not TopicInterest.objects.filter(user=user).exists()
    assert not LearnerProfile.objects.filter(user=user).exists()


def test_session_from_today_is_not_settled():
    user = _user()
    s = _session(user, day=TODAY)
    settle_previous(user, TODAY)
    s.refresh_from_db()
    assert not s.settled


def test_two_too_easy_moves_up_once():
    user = _user()
    assert apply_difficulty_signal(user, 1) is None
    assert effective_level(user) == "B1"
    assert apply_difficulty_signal(user, 1) == "harder"
    assert effective_level(user) == "B2"
    assert _profile(user).pending_signal == 0
    assert _profile(user).level_offset == 1


def test_two_too_hard_moves_down_once():
    user = _user()
    apply_difficulty_signal(user, -1)
    assert apply_difficulty_signal(user, -1) == "easier"
    assert effective_level(user) == "A2"


def test_mixed_signals_do_not_move():
    user = _user()
    for signal in (1, -1, 1, -1):
        assert apply_difficulty_signal(user, signal) is None
    assert effective_level(user) == "B1"


def test_about_right_resets_pending():
    user = _user()
    apply_difficulty_signal(user, 1)
    apply_difficulty_signal(user, 0)
    assert _profile(user).pending_signal == 0
    assert apply_difficulty_signal(user, 1) is None
    assert effective_level(user) == "B1"


def test_score_signal_without_rating():
    user = _user()
    assert session_signal(_session(user, day=date(2026, 6, 1), correct=8)) == 1
    assert session_signal(_session(user, day=date(2026, 6, 2), correct=3)) == -1
    assert session_signal(_session(user, day=date(2026, 6, 3), correct=4)) == 0
    assert session_signal(_session(user, day=date(2026, 6, 4), correct=0)) == -1
    assert session_signal(_session(user, day=date(2026, 6, 5), answered=7, correct=7)) is None


def test_rating_overrides_score():
    user = _user()
    for n, (rating, expected) in enumerate((("too_easy", 1), ("about_right", 0), ("too_hard", -1))):
        s = _session(user, day=date(2026, 6, 1 + n), correct=0)
        s.feedback = {"rating": rating}
        assert session_signal(s) == expected


def test_settle_returns_difficulty_step():
    user = _user()
    _session(user, day=date(2026, 6, 8), correct=8)
    _session(user, day=date(2026, 6, 9), correct=8)
    steps = settle_previous(user, TODAY)
    assert steps == ["We made it a little harder"]


def test_offset_clamps_and_level_clamps_at_A1_and_C2():
    low = _user("low", proficiency_level="A1")
    apply_difficulty_signal(low, -1)
    assert apply_difficulty_signal(low, -1) == "easier"
    assert effective_level(low) == "A1"
    assert _profile(low).level_offset == -1
    apply_difficulty_signal(low, -1)
    assert apply_difficulty_signal(low, -1) is None
    assert _profile(low).level_offset == -1

    high = _user("high", proficiency_level="C2")
    apply_difficulty_signal(high, 1)
    apply_difficulty_signal(high, 1)
    assert effective_level(high) == "C2"
    assert _profile(high).level_offset == 1
    apply_difficulty_signal(high, 1)
    assert apply_difficulty_signal(high, 1) is None
    assert _profile(high).level_offset == 1


def test_no_profile_means_no_offset():
    assert effective_level(_user("none")) == "B1"


def test_settle_runs_once():
    user = _user()
    _session(user)
    with patch(AI, return_value=(ITEMS, [], None)), patch(WEATHER, return_value=None):
        build_session(user, TODAY)
        first = _weight(user, "sports")
        DailySession.objects.filter(date=TODAY).delete()
        build_session(user, TODAY)
    assert first == pytest.approx(0.6)
    assert _weight(user, "sports") == pytest.approx(0.6)


def test_settle_error_never_stops_the_build():
    user = _user()
    with (
        patch("apps.core.sessions.builder.settle_previous", side_effect=RuntimeError("boom")),
        patch(AI, return_value=(ITEMS, [], None)),
        patch(WEATHER, return_value=None),
    ):
        session = build_session(user, TODAY)
    assert session.items


def test_build_prepends_difficulty_step():
    user = _user()
    _session(user, day=date(2026, 6, 8), correct=8)
    _session(user, day=date(2026, 6, 9), correct=8)
    with patch(AI, return_value=(ITEMS, [], None)), patch(WEATHER, return_value=None):
        session = build_session(user, TODAY)
    assert session.steps[0] == "We made it a little harder"


def test_build_uses_effective_level_for_words_and_ai_prompt():
    user = _user()
    LearnerProfile.objects.create(user=user, level_offset=1)
    with (
        patch(AI, return_value=(ITEMS, [], None)) as ai,
        patch(WEATHER, return_value=None),
        patch("apps.core.sessions.builder.rank_targets", return_value=([], [])) as rank,
    ):
        build_session(user, TODAY)
    assert ai.call_args.args[2] == "B2"
    assert rank.call_args.args[2] == "B2"


def test_fallback_uses_effective_level():
    user = _user()
    LearnerProfile.objects.create(user=user, level_offset=1)
    with (
        patch("apps.core.sessions.builder.fallback_items", return_value=[]) as fb,
        patch(WEATHER, return_value=None),
    ):
        build_session(user, TODAY, allow_ai=False)
    assert fb.call_args.args[2] == "B2"


def test_no_step_when_level_stays_at_the_edge():
    low = _user("edge-low", proficiency_level="A1")
    _session(low, day=date(2026, 6, 8), correct=0)
    _session(low, day=date(2026, 6, 9), correct=0)
    assert settle_previous(low, TODAY) == []
    assert _profile(low).level_offset == -1
    high = _user("edge-high", proficiency_level="C2")
    _session(high, day=date(2026, 6, 8), correct=8)
    _session(high, day=date(2026, 6, 9), correct=8)
    assert settle_previous(high, TODAY) == []


def test_one_bad_session_does_not_block_the_next():
    user = _user()
    bad = _session(user, day=date(2026, 6, 8))
    good = _session(user, day=date(2026, 6, 9))
    from apps.core.learner import settle

    real = settle._settle_one

    def flaky(u, session_id):
        if session_id == bad.pk:
            raise RuntimeError("boom")
        return real(u, session_id)

    with patch.object(settle, "_settle_one", side_effect=flaky):
        settle_previous(user, TODAY)
    good.refresh_from_db()
    bad.refresh_from_db()
    assert good.settled
    assert not bad.settled
