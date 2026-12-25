"""The 7-day trend report for the coach panel (issue #92).

`weekly_report` gathers the numbers with a handful of aggregate queries
(daily XP is bucketed in the database); the insight rules below are pure
functions of those numbers so they can be tested without a database. SRS
cards and mistakes are counted in the learner's target language only.
"""

from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.db.models import Avg, Count, Q, Sum
from django.db.models.functions import TruncDate
from django.utils import timezone

from apps.progress.models import LessonCompletion, MistakeEntry, SRSCard
from apps.progress.services import cards_in_language, mistakes_in_language

from .models import XPTransaction
from .services import get_or_create_stats, live_streak

WINDOW_DAYS = 7
STRONG_WEEK_XP = 200
LONG_STREAK = 7
GOOD_STREAK = 3
DEFAULT_ZONE = "Europe/Paris"
# The memory model expects the word to be remembered for this many days, whatever the
# learner chose in Settings.
MASTERED_STABILITY_DAYS = 21
STEADY_LESSONS = 3


# ── Insight rules (pure) ─────────────────────────────────────────────────────


def xp_insight(total_xp: int) -> dict:
    if total_xp == 0:
        return {
            "type": "warn",
            "text": "No activity this week. Even 10 minutes a day makes a difference!",
        }
    if total_xp >= STRONG_WEEK_XP:
        return {
            "type": "great",
            "text": f"Excellent week, {total_xp} XP earned! Keep this momentum.",
        }
    return {
        "type": "ok",
        "text": f"You earned {total_xp} XP this week. Try to hit 200 XP for a strong week.",
    }


def streak_insight(streak: int) -> dict | None:
    if streak >= LONG_STREAK:
        return {
            "type": "great",
            "text": f"{streak}-day streak! Consistency is the fastest path to fluency.",
        }
    if streak >= GOOD_STREAK:
        return {
            "type": "ok",
            "text": f"{streak}-day streak going. Don't break it, log in tomorrow!",
        }
    if streak == 0:
        return {
            "type": "warn",
            "text": "Your streak reset. Start a new one today, every day counts.",
        }
    return None


def mistakes_insight(count: int, top_type: str | None) -> dict:
    if count == 0:
        return {"type": "great", "text": "Zero mistakes this week, flawless!"}
    top = (top_type or "grammar").replace("_", " ")
    plural = "s" if count != 1 else ""
    return {
        "type": "tip",
        "text": (
            f"You made {count} mistake{plural} this week, mostly in {top}. "
            "Review them in the Mistakes journal."
        ),
    }


def srs_insight(due: int, mastered: int) -> dict | None:
    """What is left of today's flashcards; once they are done, the words known for good."""
    if due > 0:
        plural = "s" if due != 1 else ""
        return {
            "type": "tip",
            "text": f"{due} flashcard{plural} for today, then you are done.",
        }
    if mastered > 0:
        plural = "s" if mastered != 1 else ""
        return {
            "type": "great",
            "text": (
                f"{mastered} SRS card{plural} mastered (likely to be remembered for 3 weeks or more). "
                "Great long-term retention!"
            ),
        }
    return None


def activity_insight(dominant_activity: str | None, lessons: int) -> dict | None:
    if dominant_activity == "conjugation_drill" and lessons == 0:
        return {
            "type": "tip",
            "text": (
                "You've been drilling conjugations, nice! "
                "Balance it with a lesson or quiz for full coverage."
            ),
        }
    if lessons >= STEADY_LESSONS:
        return {
            "type": "great",
            "text": f"{lessons} lessons completed this week. Solid learning pace!",
        }
    return None


def build_insights(
    *,
    total_xp: int,
    streak: int,
    mistakes: int,
    top_mistake_type: str | None,
    srs_due: int,
    srs_mastered: int,
    dominant_activity: str | None,
    lessons: int,
) -> list[dict]:
    """The coach's notes, in display order; a rule with nothing to say is skipped."""
    rules = (
        xp_insight(total_xp),
        streak_insight(streak),
        mistakes_insight(mistakes, top_mistake_type),
        srs_insight(srs_due, srs_mastered),
        activity_insight(dominant_activity, lessons),
    )
    return [rule for rule in rules if rule is not None]


# ── Data gathering ───────────────────────────────────────────────────────────


def learner_zone(user) -> ZoneInfo:
    """The learner's timezone; an invalid stored value means Europe/Paris."""
    try:
        return ZoneInfo(user.timezone)
    except (ZoneInfoNotFoundError, ValueError, TypeError):
        return ZoneInfo(DEFAULT_ZONE)


def week_start(now, zone) -> datetime:
    """Local midnight that opens the learner's last seven days (today and the 6 before)."""
    today = now.astimezone(zone).date()
    return datetime.combine(today - timedelta(days=WINDOW_DAYS - 1), time.min, tzinfo=zone)


def _xp_summary(user, now, week_ago) -> tuple[int, list[dict], list[dict]]:
    """Total XP, XP per activity and the 7 daily buckets, from one query."""
    zone = learner_zone(user)
    rows = (
        XPTransaction.objects.filter(user=user, created_at__gte=week_ago)
        .annotate(day=TruncDate("created_at", tzinfo=zone))
        .values("day", "activity_type")
        .annotate(total=Sum("xp_amount"), n=Count("id"))
    )
    by_day: dict = {}
    by_type: dict[str, dict] = {}
    for row in rows:
        by_day[row["day"]] = by_day.get(row["day"], 0) + row["total"]
        entry = by_type.setdefault(row["activity_type"], {"total": 0, "count": 0})
        entry["total"] += row["total"]
        entry["count"] += row["n"]

    today = now.astimezone(zone).date()
    daily = [
        {"date": day.isoformat(), "xp": by_day.get(day, 0)}
        for day in (today - timedelta(days=i) for i in range(WINDOW_DAYS - 1, -1, -1))
    ]
    top_activities = sorted(
        (
            {"activity_type": kind, "total": v["total"], "count": v["count"]}
            for kind, v in by_type.items()
        ),
        key=lambda item: (-item["total"], item["activity_type"]),
    )
    return sum(by_day.values()), daily, top_activities


def weekly_report(user, now=None) -> dict:
    """The coach panel payload for the learner's last 7 days."""
    from apps.core.sessions.builder import session_date
    from apps.progress.daily import day_plan

    now = now or timezone.now()
    week_ago = week_start(now, learner_zone(user))
    language = user.target_language

    total_xp, daily_xp, top_activities = _xp_summary(user, now, week_ago)

    lessons = LessonCompletion.objects.filter(user=user, completed_at__gte=week_ago).aggregate(
        n=Count("id"), avg_score=Avg("score"), avg_total=Avg("total_questions")
    )
    avg_score_pct = None
    if lessons["avg_score"] is not None:
        avg_total = lessons["avg_total"] or 1
        avg_score_pct = round((lessons["avg_score"] / avg_total) * 100)

    mistakes = MistakeEntry.objects.filter(user=user, created_at__gte=week_ago).filter(
        mistakes_in_language(language)
    )
    mistake_types = list(
        mistakes.values("mistake_type").annotate(n=Count("id")).order_by("-n", "mistake_type")
    )
    mistakes_count = sum(item["n"] for item in mistake_types)
    sample_mistakes = list(
        mistakes.order_by("-created_at").values("user_answer", "correct_answer", "mistake_type")[:3]
    )

    srs = (
        SRSCard.objects.filter(user=user)
        .filter(cards_in_language(language))
        .aggregate(
            total=Count("id"),
            mastered=Count("id", filter=Q(stability__gte=MASTERED_STABILITY_DAYS)),
        )
    )

    srs["due"] = day_plan(user, now).total

    stats = get_or_create_stats(user)
    # The session day (from 03:00), not the calendar day of the XP chart.
    streak = live_streak(stats, session_date(user, now.astimezone(learner_zone(user))))

    insights = build_insights(
        total_xp=total_xp,
        streak=streak,
        mistakes=mistakes_count,
        top_mistake_type=mistake_types[0]["mistake_type"] if mistake_types else None,
        srs_due=srs["due"],
        srs_mastered=srs["mastered"],
        dominant_activity=top_activities[0]["activity_type"] if top_activities else None,
        lessons=lessons["n"],
    )
    return {
        "week": {
            "total_xp": total_xp,
            "lessons_completed": lessons["n"],
            "avg_score_pct": avg_score_pct,
            "mistakes": mistakes_count,
            "daily_xp": daily_xp,
        },
        "srs": srs,
        "streak": streak,
        "level": stats.level,
        "top_activities": top_activities[:4],
        "top_mistake_types": mistake_types[:3],
        "sample_mistakes": sample_mistakes,
        "insights": insights,
    }
