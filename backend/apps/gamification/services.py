"""Gamification service, XP, streaks, badges, levels."""

from datetime import date
from typing import Optional

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import F

from .constants import LEVEL_THRESHOLDS
from .models import Badge, UserBadge, UserStats, XPTransaction

User = get_user_model()


def get_level(total_xp: int) -> tuple[str, int]:
    """Return (level_name, level_index) for the given XP total.

    Iterates thresholds in reverse to find the highest matching level.
    """
    for idx in range(len(LEVEL_THRESHOLDS) - 1, -1, -1):
        threshold, name = LEVEL_THRESHOLDS[idx]
        if total_xp >= threshold:
            return name, idx
    return LEVEL_THRESHOLDS[0][1], 0


def get_or_create_stats(user) -> UserStats:
    """Return the UserStats row for the user, creating one if needed."""
    stats, _ = UserStats.objects.get_or_create(user=user)
    return stats


def _locked_stats(user) -> UserStats:
    """Return the user's UserStats row locked for update (caller must be atomic).

    The lock serialises concurrent awards and streak updates for one user, so the
    duplicate check in award_xp and the streak read-modify-write cannot interleave.
    """
    stats, _ = UserStats.objects.select_for_update().get_or_create(user=user)
    return stats


@transaction.atomic
def award_xp(
    user,
    activity_type: str,
    xp_amount: int,
    source_id: Optional[str] = None,
) -> tuple[UserStats, Optional[XPTransaction], list[UserBadge]]:
    """Award XP to a user, at most once per (activity_type, source_id).

    source_id is the idempotency key: it must identify the real-world event the
    XP is for (e.g. a quiz session, or a card review on a given day). If the user
    already has a transaction with the same activity_type and source_id, nothing
    is awarded. Awards without a source_id are never de-duplicated.

    Returns (stats, transaction, new_badges). transaction is None and new_badges
    is empty when the award was a duplicate.
    """
    stats = _locked_stats(user)

    if source_id is None:
        txn = XPTransaction.objects.create(
            user=user,
            activity_type=activity_type,
            xp_amount=xp_amount,
        )
    else:
        # get_or_create also absorbs an IntegrityError from the unique constraint.
        txn, created = XPTransaction.objects.get_or_create(
            user=user,
            activity_type=activity_type,
            source_id=source_id,
            defaults={"xp_amount": xp_amount},
        )
        if not created:
            return stats, None, []

    UserStats.objects.filter(pk=stats.pk).update(total_xp=F("total_xp") + xp_amount)
    stats.refresh_from_db(fields=["total_xp"])
    _, stats.level = get_level(stats.total_xp)
    stats.save(update_fields=["level"])

    new_badges = check_badges(user)

    return stats, txn, new_badges


_STREAK_FIELDS = ["current_streak", "longest_streak", "last_active_date"]


@transaction.atomic
def check_streak(user, today: Optional[date] = None) -> UserStats:
    """Update the user's streak based on last_active_date.

    Call this whenever the user performs any practice activity.
    If today is the day after last_active_date, increment streak.
    If today == last_active_date, do nothing.
    If there is a gap of 2+ days, reset streak to 1.

    Only the streak fields are written, so a concurrent award_xp is never undone.
    """
    if today is None:
        today = date.today()

    stats = _locked_stats(user)

    if stats.last_active_date is None:
        # First ever activity
        stats.current_streak = 1
        stats.longest_streak = 1
        stats.last_active_date = today
        stats.save(update_fields=_STREAK_FIELDS)
        return stats

    if stats.last_active_date == today:
        # Already active today, no change
        return stats

    delta = (today - stats.last_active_date).days

    if delta == 1:
        # Consecutive day
        stats.current_streak += 1
    else:
        # Streak broken
        stats.current_streak = 1

    stats.longest_streak = max(stats.longest_streak, stats.current_streak)
    stats.last_active_date = today
    stats.save(update_fields=_STREAK_FIELDS)
    return stats


def check_badges(user) -> list[UserBadge]:
    """Evaluate all badge criteria and award any newly earned badges.

    Returns a list of newly created UserBadge instances.
    """
    stats = get_or_create_stats(user)
    already_earned = set(UserBadge.objects.filter(user=user).values_list("badge_id", flat=True))
    all_badges = Badge.objects.exclude(id__in=already_earned)

    new_badges = []
    cache: dict[str, int] = {}
    for badge in all_badges:
        earned = _evaluate_badge(badge, stats, user, cache)
        if earned:
            ub = UserBadge.objects.create(user=user, badge=badge)
            new_badges.append(ub)

    return new_badges


def get_next_level(total_xp: int) -> Optional[tuple[int, int]]:
    """Return (next_level_index, xp_needed) or None at the top level."""
    _, idx = get_level(total_xp)
    if idx + 1 >= len(LEVEL_THRESHOLDS):
        return None
    return idx + 1, LEVEL_THRESHOLDS[idx + 1][0] - total_xp


def badge_current_value(
    badge: Badge, stats: UserStats, user, cache: Optional[dict[str, int]] = None
) -> int:
    """Return the learner's current number for the badge's criteria_type.

    For ``level`` badges the criteria value is an XP threshold, so the current
    value is total XP. An unknown criteria_type gives 0. Pass one ``cache`` dict
    across several badges so each distinct criteria_type is computed (and
    queried) at most once.
    """
    ct = badge.criteria_type
    if cache is not None and ct in cache:
        return cache[ct]
    value = _compute_current_value(ct, stats, user)
    if cache is not None:
        cache[ct] = value
    return value


def _compute_current_value(ct: str, stats: UserStats, user) -> int:
    if ct in ("total_xp", "level"):
        return stats.total_xp

    if ct == "streak_days":
        return stats.current_streak

    if ct == "quizzes_completed":
        from apps.practice.models import QuizSession

        return QuizSession.objects.filter(
            user=user,
            completed_at__isnull=False,
        ).count()

    if ct == "perfect_quizzes":
        from apps.practice.models import QuizSession

        return (
            QuizSession.objects.filter(
                user=user,
                completed_at__isnull=False,
            )
            .extra(where=["score = total_questions"])
            .count()
        )

    if ct == "ai_conversations":
        from django.db.models import Count

        from apps.assistant.models import Conversation

        return (
            Conversation.objects.filter(user=user)
            .annotate(
                msg_count=Count("messages"),
            )
            .filter(msg_count__gte=5)
            .count()
        )

    return 0


def _evaluate_badge(
    badge: Badge, stats: UserStats, user, cache: Optional[dict[str, int]] = None
) -> bool:
    """Check whether a single badge's criteria are met."""
    if badge.criteria_type not in _KNOWN_CRITERIA:
        return False
    return badge_current_value(badge, stats, user, cache) >= badge.criteria_value


_KNOWN_CRITERIA = {
    "total_xp",
    "level",
    "streak_days",
    "quizzes_completed",
    "perfect_quizzes",
    "ai_conversations",
}
