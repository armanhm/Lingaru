"""The trend report's insight rules are pure functions (issue #92)."""

import pytest

from apps.gamification.trend import (
    activity_insight,
    build_insights,
    mistakes_insight,
    srs_insight,
    streak_insight,
    xp_insight,
)


def test_xp_insight_warns_on_a_silent_week():
    assert xp_insight(0)["type"] == "warn"


@pytest.mark.parametrize("xp, kind", [(1, "ok"), (199, "ok"), (200, "great"), (900, "great")])
def test_xp_insight_thresholds(xp, kind):
    result = xp_insight(xp)
    assert result["type"] == kind
    assert str(xp) in result["text"]


@pytest.mark.parametrize(
    "streak, kind",
    [(0, "warn"), (3, "ok"), (6, "ok"), (7, "great"), (30, "great")],
)
def test_streak_insight_thresholds(streak, kind):
    assert streak_insight(streak)["type"] == kind


@pytest.mark.parametrize("streak", [1, 2])
def test_streak_insight_is_silent_for_a_short_streak(streak):
    assert streak_insight(streak) is None


def test_mistakes_insight_celebrates_zero():
    assert mistakes_insight(0, None) == {
        "type": "great",
        "text": "Zero mistakes this week, flawless!",
    }


def test_mistakes_insight_names_the_top_type_and_pluralises():
    one = mistakes_insight(1, "word_order")["text"]
    many = mistakes_insight(4, "word_order")["text"]
    assert "1 mistake this" in one
    assert "4 mistakes this" in many
    assert "word order" in many


def test_mistakes_insight_defaults_to_grammar_without_a_type():
    assert "grammar" in mistakes_insight(2, None)["text"]


def test_srs_insight_says_what_today_holds_without_a_warning():
    many = srs_insight(due=60, mastered=10)
    assert many == {"type": "tip", "text": "60 flashcards for today, then you are done."}
    assert srs_insight(due=1, mastered=0)["text"].startswith("1 flashcard for today,")


def test_srs_insight_celebrates_mastered_cards():
    one = srs_insight(due=0, mastered=1)
    assert one["type"] == "great"
    assert "1 SRS card mastered (likely to be remembered for 3 weeks or more)" in one["text"]
    assert "2 SRS cards mastered" in srs_insight(due=0, mastered=2)["text"]


def test_srs_insight_is_silent_with_nothing_to_say():
    assert srs_insight(due=0, mastered=0) is None


def test_activity_insight_nudges_a_drill_only_week():
    assert activity_insight("conjugation_drill", lessons=0)["type"] == "tip"


def test_activity_insight_celebrates_a_lesson_streak():
    assert activity_insight("lesson", lessons=3)["type"] == "great"
    assert activity_insight(None, lessons=5)["type"] == "great"


def test_activity_insight_is_silent_otherwise():
    assert activity_insight("lesson", lessons=2) is None
    assert activity_insight("conjugation_drill", lessons=1) is None


def test_build_insights_keeps_the_rule_order_and_skips_silent_rules():
    result = build_insights(
        total_xp=0,
        streak=1,
        mistakes=0,
        top_mistake_type=None,
        srs_due=0,
        srs_mastered=0,
        dominant_activity=None,
        lessons=0,
    )
    assert [r["type"] for r in result] == ["warn", "great"]
