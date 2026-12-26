"""record_activity: the XP, the day and the badges of one thing the learner did."""

import json
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch

import pytest

from apps.gamification.constants import DEFAULT_BADGES, XPActivity
from apps.gamification.models import Badge, UserBadge, UserStats, XPTransaction
from apps.gamification.serializers import XPTransactionSerializer
from apps.gamification.services import Award, check_streak, record_activity

LOCALES = Path(__file__).resolve().parents[4] / "frontend" / "src" / "locales"


def _rows(user):
    rows = XPTransaction.objects.filter(user=user).order_by("id")
    return list(rows.values_list("activity_type", "xp_amount", "source_id"))


def _badge(name, criteria_type, value):
    return Badge.objects.create(name=name, criteria_type=criteria_type, criteria_value=value)


def _names(user):
    return set(user.earned_badges.values_list("badge__name", flat=True))


# ---------------------------------------------------------------- the activities


def test_an_activity_is_its_stored_type_with_its_xp_and_label():
    assert XPActivity.DICTATION == "dictation"
    assert XPActivity.DICTATION.xp == 15
    assert XPActivity.DICTATION.label == "Dictation exercise"


def test_an_award_counts_its_units_and_bonus():
    award = Award(XPActivity.GRAMMAR, "s1", kind="drill", times=4, bonus=10)
    assert (award.activity_type, award.xp) == ("grammar_drill", 22)
    assert type(award.activity_type) is str
    assert type(Award(XPActivity.DICTATION).activity_type) is str


@pytest.mark.parametrize(
    ("stored", "label"),
    [
        ("quiz_correct", "Quiz, correct answer"),
        ("discover_interact", "Discover card"),
        ("mini_game_gender_snap", "Mini game, gender snap"),
        ("grammar_drill", "Grammar, drill"),
        ("exam_CO_mock", "Exam, CO mock"),
        # A type the app wrote once and no longer does.
        ("voice_chat", "Voice Chat"),
    ],
)
def test_the_history_names_every_type(stored, label):
    row = XPTransaction(activity_type=stored, xp_amount=1)
    assert XPTransactionSerializer(row).data["description"] == label


@pytest.mark.parametrize("language", ["en", "fr"])
def test_the_page_has_a_name_for_every_activity(language):
    locale = json.loads((LOCALES / f"{language}.json").read_text(encoding="utf-8"))
    assert set(XPActivity.values) <= set(locale["gamification"]["activities"])


# ---------------------------------------------------------------- the service


@pytest.mark.django_db
class TestRecordActivity:
    def test_gives_the_xp_and_marks_the_day(self, user):
        recorded = record_activity(user, Award(XPActivity.LESSON_COMPLETE, "lesson_1"))
        assert recorded == (50, 50)
        assert _rows(user) == [("lesson_complete", 50, "lesson_1")]
        assert UserStats.objects.get(user=user).current_streak == 1

    def test_several_awards_are_one_activity(self, user):
        recorded = record_activity(
            user,
            Award(XPActivity.QUIZ_CORRECT, "quiz_session_1", times=3),
            Award(XPActivity.QUIZ_PERFECT, "quiz_session_1"),
        )
        assert recorded == (40, 40)
        assert [row[:2] for row in _rows(user)] == [("quiz_correct", 15), ("quiz_perfect", 25)]

    def test_a_repeat_gives_nothing_and_still_marks_the_day(self, user):
        award = Award(XPActivity.DICTATION, "dictation_clip_1")
        record_activity(user, award)
        UserStats.objects.update(last_active_date=None, current_streak=0)
        assert record_activity(user, award) == (0, 15)
        assert UserStats.objects.get(user=user).current_streak == 1

    def test_an_award_of_nothing_leaves_no_row(self, user):
        record_activity(user, Award(XPActivity.QUIZ_CORRECT, "quiz_session_1", times=0))
        assert _rows(user) == []
        assert UserStats.objects.get(user=user).current_streak == 1

    def test_a_streak_badge_comes_with_the_activity_that_earns_it(self, user):
        _badge("Week", "streak_days", 7)
        day = date(2026, 11, 10)
        for n in range(6):
            check_streak(user, day + timedelta(days=n))
        assert _names(user) == set()
        with patch(
            "apps.gamification.services._session_date", return_value=day + timedelta(days=6)
        ):
            record_activity(user, Award(XPActivity.SRS_REVIEW, "srs_card_1"))
        assert _names(user) == {"Week"}

    def test_a_failing_streak_keeps_the_xp_and_its_badges(self, user, broken_streak):
        _badge("Ten", "total_xp", 10)
        assert record_activity(user, Award(XPActivity.SRS_REVIEW, "srs_card_1")).xp == 10
        assert _names(user) == {"Ten"}
        assert UserStats.objects.get(user=user).last_active_date is None

    def test_nothing_is_kept_when_the_badges_fail(self, user):
        with (
            patch("apps.gamification.services.check_badges", side_effect=RuntimeError),
            pytest.raises(RuntimeError),
        ):
            record_activity(
                user,
                Award(XPActivity.QUIZ_CORRECT, "quiz_session_1"),
                Award(XPActivity.QUIZ_PERFECT, "quiz_session_1"),
            )
        assert _rows(user) == []
        assert not UserStats.objects.filter(total_xp__gt=0).exists()


@pytest.mark.django_db
class TestCost:
    """The queries of an activity that earns no badge, with every default badge still open."""

    @pytest.fixture(autouse=True)
    def badges(self, user):
        for badge in DEFAULT_BADGES:
            Badge.objects.create(**badge)
        check_streak(user)

    def test_one_award(self, user, django_assert_num_queries):
        with django_assert_num_queries(20):
            record_activity(user, Award(XPActivity.SRS_REVIEW, "srs_card_1"))
        assert not UserBadge.objects.exists()

    def test_a_second_award_adds_only_its_own_rows(self, user, django_assert_num_queries):
        with django_assert_num_queries(27):
            record_activity(
                user,
                Award(XPActivity.QUIZ_CORRECT, "quiz_session_1"),
                Award(XPActivity.QUIZ_PERFECT, "quiz_session_1"),
            )

    def test_a_repeat(self, user, django_assert_num_queries):
        record_activity(user, Award(XPActivity.SRS_REVIEW, "srs_card_1"))
        with django_assert_num_queries(9):
            record_activity(user, Award(XPActivity.SRS_REVIEW, "srs_card_1"))
