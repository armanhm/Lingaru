"""Characterisation of the trend report response (issue #92)."""

from datetime import UTC, datetime, timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.content.models import Lesson, Question, Topic, Vocabulary
from apps.gamification.models import UserStats, XPTransaction
from apps.progress.models import LessonCompletion, MistakeEntry, SRSCard
from tests.factories import UserFactory

NOW = datetime(2026, 3, 15, 12, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def fixed_now(monkeypatch):
    monkeypatch.setattr(timezone, "now", lambda: NOW)


def _get(user):
    client = APIClient()
    client.force_authenticate(user)
    return client.get("/api/gamification/trend/")


def _xp(user, activity, amount, days_ago, hour=10):
    txn = XPTransaction.objects.create(user=user, activity_type=activity, xp_amount=amount)
    when = (NOW - timedelta(days=days_ago)).replace(hour=hour)
    XPTransaction.objects.filter(pk=txn.pk).update(created_at=when)


def _learner_with_data():
    user = UserFactory(target_language="fr", timezone="UTC")
    topic = Topic.objects.create(
        name_fr="Theme", name_en="Topic", order=1, difficulty_level=1, language="fr"
    )
    lesson = Lesson.objects.create(
        topic=topic, type="vocab", title="L", order=1, difficulty=1, language="fr"
    )
    question = Question.objects.create(
        lesson=lesson,
        type="fill_blank",
        prompt="P",
        correct_answer="a",
        difficulty=1,
        language="fr",
    )
    _xp(user, "lesson", 100, 0)
    _xp(user, "lesson", 20, 0, hour=11)
    _xp(user, "quiz", 50, 2)
    _xp(user, "conjugation_drill", 10, 6)
    _xp(user, "lesson", 999, 9)  # outside the window
    second = Lesson.objects.create(
        topic=topic, type="vocab", title="L2", order=2, difficulty=1, language="fr"
    )
    for done, score, total in ((lesson, 8, 10), (second, 6, 10)):
        LessonCompletion.objects.create(user=user, lesson=done, score=score, total_questions=total)
    for kind in ("grammar", "grammar", "spelling"):
        MistakeEntry.objects.create(
            user=user,
            question=question,
            user_answer="x",
            correct_answer="a",
            mistake_type=kind,
        )
    past = NOW - timedelta(days=1)
    for i in range(7):
        vocab = Vocabulary.objects.create(
            lesson=lesson, french=f"mot{i}", english=f"w{i}", language="fr"
        )
        SRSCard.objects.create(
            user=user,
            vocabulary=vocab,
            last_reviewed_at=past - timedelta(days=30),
            next_review_at=past,
            stability=21 if i < 2 else 20.9,
            difficulty=5,
            interval_days=30,
        )
    UserStats.objects.update_or_create(user=user, defaults={"current_streak": 4, "level": 3})
    return user


@pytest.mark.django_db
def test_report_for_a_learner_with_data():
    user = _learner_with_data()

    body = _get(user).json()

    assert body["week"] == {
        "total_xp": 180,
        "lessons_completed": 2,
        "avg_score_pct": 70,
        "mistakes": 3,
        "daily_xp": [
            {"date": "2026-03-09", "xp": 10},
            {"date": "2026-03-10", "xp": 0},
            {"date": "2026-03-11", "xp": 0},
            {"date": "2026-03-12", "xp": 0},
            {"date": "2026-03-13", "xp": 50},
            {"date": "2026-03-14", "xp": 0},
            {"date": "2026-03-15", "xp": 120},
        ],
    }
    assert body["srs"] == {"total": 7, "due": 7, "mastered": 2}
    assert body["streak"] == 4
    assert body["level"] == 3
    assert body["top_activities"] == [
        {"activity_type": "lesson", "total": 120, "count": 2},
        {"activity_type": "quiz", "total": 50, "count": 1},
        {"activity_type": "conjugation_drill", "total": 10, "count": 1},
    ]
    assert body["top_mistake_types"] == [
        {"mistake_type": "grammar", "n": 2},
        {"mistake_type": "spelling", "n": 1},
    ]
    assert len(body["sample_mistakes"]) == 3
    assert set(body["sample_mistakes"][0]) == {"user_answer", "correct_answer", "mistake_type"}
    assert body["insights"] == [
        {
            "type": "ok",
            "text": "You earned 180 XP this week. Try to hit 200 XP for a strong week.",
        },
        {
            "type": "ok",
            "text": "4-day streak going. Don't break it, log in tomorrow!",
        },
        {
            "type": "tip",
            "text": "You made 3 mistakes this week, mostly in grammar. Review them in the Mistakes journal.",
        },
        {
            "type": "tip",
            "text": "7 flashcards for today, then you are done.",
        },
    ]


@pytest.mark.django_db
def test_report_has_the_keys_the_progress_page_reads():
    """Recent activity and the week's XP: frontend/src/components/progress/RecentActivity.jsx
    and pages/Progress.jsx. A key renamed here must be renamed there too."""
    body = _get(_learner_with_data()).json()

    assert {"week", "streak", "top_activities", "sample_mistakes"} <= set(body)
    assert "total_xp" in body["week"]
    for activity in body["top_activities"]:
        assert set(activity) == {"activity_type", "total", "count"}
    for mistake in body["sample_mistakes"]:
        assert set(mistake) == {"user_answer", "correct_answer", "mistake_type"}


@pytest.mark.django_db
def test_report_for_a_learner_with_no_data():
    user = UserFactory(target_language="fr", timezone="UTC")

    body = _get(user).json()

    assert body["week"]["total_xp"] == 0
    assert body["week"]["lessons_completed"] == 0
    assert body["week"]["avg_score_pct"] is None
    assert body["week"]["mistakes"] == 0
    assert [d["xp"] for d in body["week"]["daily_xp"]] == [0] * 7
    assert body["week"]["daily_xp"][-1]["date"] == "2026-03-15"
    assert body["srs"] == {"total": 0, "due": 0, "mastered": 0}
    assert body["streak"] == 0
    assert body["top_activities"] == []
    assert body["top_mistake_types"] == []
    assert body["sample_mistakes"] == []
    assert body["insights"] == [
        {
            "type": "warn",
            "text": "No activity this week. Even 10 minutes a day makes a difference!",
        },
        {
            "type": "warn",
            "text": "Your streak reset. Start a new one today, every day counts.",
        },
        {"type": "great", "text": "Zero mistakes this week, flawless!"},
    ]


@pytest.mark.django_db
def test_report_query_count_is_flat(django_assert_num_queries):
    user = _learner_with_data()

    # Assumes the stats row exists (the fixture creates it): a first read would insert it.
    with django_assert_num_queries(9):
        assert _get(user).status_code == 200


@pytest.mark.django_db
def test_report_buckets_a_late_evening_xp_on_its_own_day():
    user = UserFactory(target_language="fr", timezone="UTC")
    _xp(user, "lesson", 30, 1, hour=23)
    _xp(user, "lesson", 5, 0, hour=0)

    daily = _get(user).json()["week"]["daily_xp"]

    assert daily[-2:] == [{"date": "2026-03-14", "xp": 30}, {"date": "2026-03-15", "xp": 5}]


@pytest.mark.django_db
@pytest.mark.parametrize(
    "zone, before, after",
    [
        # NOW is 2026-03-15 12:00 UTC. Auckland is UTC+13 (local 01:00 on the 16th).
        (
            "Pacific/Auckland",
            (NOW.replace(hour=10, minute=59), "2026-03-15"),
            (NOW.replace(hour=11), "2026-03-16"),
        ),
        # Los Angeles is UTC-7 (local 05:00 on the 15th); midnight is 07:00 UTC.
        (
            "America/Los_Angeles",
            (NOW.replace(hour=6, minute=59), "2026-03-14"),
            (NOW.replace(hour=7), "2026-03-15"),
        ),
    ],
)
def test_daily_buckets_follow_the_learners_timezone(zone, before, after):
    user = UserFactory(target_language="fr", timezone=zone)
    for when, _day in (before, after):
        txn = XPTransaction.objects.create(user=user, activity_type="lesson", xp_amount=10)
        XPTransaction.objects.filter(pk=txn.pk).update(created_at=when)

    daily = {d["date"]: d["xp"] for d in _get(user).json()["week"]["daily_xp"]}

    assert daily[before[1]] == 10
    assert daily[after[1]] == 10


@pytest.mark.django_db
def test_an_invalid_timezone_falls_back_to_europe_paris():
    user = UserFactory(target_language="fr", timezone="Not/AZone")
    txn = XPTransaction.objects.create(user=user, activity_type="lesson", xp_amount=10)
    XPTransaction.objects.filter(pk=txn.pk).update(
        created_at=(NOW - timedelta(days=1)).replace(hour=23, minute=30)
    )

    daily = _get(user).json()["week"]["daily_xp"]

    assert daily[-1] == {"date": "2026-03-15", "xp": 10}  # 00:30 in Paris


@pytest.mark.django_db
def test_week_runs_over_the_learners_last_seven_local_days():
    # Auckland is UTC+13: NOW is 01:00 on 2026-03-16 local, so the week opens at
    # local midnight of 2026-03-10, which is 2026-03-09 11:00 UTC.
    user = UserFactory(target_language="fr", timezone="Pacific/Auckland")
    opens = datetime(2026, 3, 9, 11, 0, tzinfo=UTC)
    for when, xp in ((opens - timedelta(minutes=1), 500), (opens, 7), (NOW, 3)):
        txn = XPTransaction.objects.create(user=user, activity_type="lesson", xp_amount=xp)
        XPTransaction.objects.filter(pk=txn.pk).update(created_at=when)

    week = _get(user).json()["week"]

    assert week["daily_xp"][0] == {"date": "2026-03-10", "xp": 7}
    assert week["total_xp"] == 10
    assert week["total_xp"] == sum(d["xp"] for d in week["daily_xp"])


@pytest.mark.django_db
def test_equal_activity_totals_break_ties_by_name():
    user = UserFactory(target_language="fr", timezone="UTC")
    _xp(user, "quiz", 20, 0)
    _xp(user, "lesson", 20, 0)

    top = _get(user).json()["top_activities"]

    assert [t["activity_type"] for t in top] == ["lesson", "quiz"]
