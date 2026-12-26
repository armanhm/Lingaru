"""Gamification service, XP, streaks, badges, levels."""

import logging
from collections.abc import Iterable
from datetime import date, datetime, timedelta
from functools import partial
from typing import Optional

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import F

from .constants import LEVEL_THRESHOLDS
from .models import Badge, UserBadge, UserStats, XPTransaction
from .new_badges import tell

User = get_user_model()

logger = logging.getLogger(__name__)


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
    stats.user = user  # reading it back (their time zone) costs no query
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
    created_at: Optional[datetime] = None,
) -> tuple[UserStats, Optional[XPTransaction], list[UserBadge]]:
    """Award XP to a user, at most once per (activity_type, source_id).

    source_id is the idempotency key: it must identify the real-world event the
    XP is for (e.g. a quiz session, or a card review on a given day). If the user
    already has a transaction with the same activity_type and source_id, nothing
    is awarded. Awards without a source_id are never de-duplicated. `created_at` dates an
    award for practice done earlier, such as an answer that waited offline.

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

    if created_at is not None:
        # auto_now_add ignores a value given to create().
        txn.created_at = created_at
        txn.save(update_fields=["created_at"])

    UserStats.objects.filter(pk=stats.pk).update(total_xp=F("total_xp") + xp_amount)
    stats.refresh_from_db(fields=["total_xp"])
    _, stats.level = get_level(stats.total_xp)
    stats.save(update_fields=["level"])

    new_badges = check_badges(user)

    return stats, txn, new_badges


_STREAK_FIELDS = ["current_streak", "longest_streak", "last_active_date"]


@transaction.atomic
def check_streak(user, today: Optional[date] = None) -> UserStats:
    """Mark a day of practice: the learner's session day (03:00 to 02:59 in their time zone).

    Call this whenever the learner practises, after the save and in its transaction (with
    `safe_check_streak` where a failure must not cost the learner their answer). The day
    after the last active day adds one to the streak, and the same day changes nothing.
    Neither does an earlier day than the last one: it is stored ahead when it was written
    with the server's date. A later day starts again at 1, unless what the learner did fills
    the gap: they moved east, or a day was not marked.

    Never awards XP, and only the streak fields are written, so a concurrent award_xp is
    never undone. A day that moves the streak also grants the streak badges it reaches.
    """
    if today is None:
        today = _session_date(user)

    stats = _locked_stats(user)
    last = stats.last_active_date
    if last is not None and last >= today:
        return stats

    if last is None:
        stats.current_streak = 1
    elif last == today - timedelta(days=1):
        stats.current_streak += 1
    else:
        stats.current_streak = _streak_after_gap(user, stats, today)
    stats.longest_streak = max(stats.longest_streak, stats.current_streak)
    stats.last_active_date = today
    stats.save(update_fields=_STREAK_FIELDS)
    check_badges(user, criteria_types=("streak_days",))
    return stats


def _streak_after_gap(user, stats: UserStats, today: date) -> int:
    """The streak on `today`, a day of practice, when the last marked day is before
    yesterday: the run in the rows, or the stored one when no day since was missed."""
    from apps.core import activity

    days = {*activity.day_counts(user, activity.BEGINNING, today), today}
    current = activity.runs(days, today).current
    last = stats.last_active_date
    missed = (last + timedelta(days=n) for n in range(1, (today - last).days))
    if all(day in days for day in missed):
        # The stored run may be longer than its rows (see recount_streak). The days since
        # add none: after a move they may be days already counted, seen in another zone.
        current = max(current, stats.current_streak + 1)
    return current


def safe_check_streak(user, today: Optional[date] = None) -> Optional[UserStats]:
    """check_streak that never raises: a saved answer is worth more than its day.

    An error, in the badges too, is logged and gives None. The work runs in its own
    savepoint, so a database error cannot poison the caller's transaction.
    """
    try:
        with transaction.atomic():
            return check_streak(user, today)
    except Exception:
        logger.exception("check_streak failed")
        return None


def safe_mark_day(user, day: date) -> None:
    """Mark the session day of practice that may arrive late, and never raise.

    `check_streak` marks today, or a day after the last marked one. A past day before the
    last one can join two runs, which only the rows can tell: `recount_streak` reads them,
    so the practice must be saved before this. Badges as in check_streak.
    """
    try:
        with transaction.atomic():
            today = _session_date(user)
            stats = check_streak(user, day)
            if day < today and day < stats.last_active_date:
                recount_streak(user)
                check_badges(user, criteria_types=("streak_days",))
    except Exception:
        logger.exception("mark_day failed")


def _session_date(user) -> date:
    from apps.core.sessions.builder import session_date

    return session_date(user)


def live_streak(stats: UserStats, today: date) -> int:
    """The current streak to show on the learner's session day `today`: the stored one, or 0
    when the last active day is before yesterday."""
    last = stats.last_active_date
    if last is not None and last < today - timedelta(days=1):
        return 0
    return stats.current_streak


@transaction.atomic
def recount_streak(user, today: Optional[date] = None, *, save: bool = True):
    """Rebuild the learner's streak from what they did; (before, after), each a tuple of
    current, longest and last active day.

    The longest run never goes down. The days of a streak still going are joined to those
    in the rows: some practice leaves no row on its day (a repeated drill of a learner of
    English, a writing draft continued later), and without them the last active day could
    move back and tomorrow's practice reset the streak. A learner with no practice gets no
    row.
    """
    from apps.core import activity

    today = today or _session_date(user)
    # Locked before the rows are read, so an answer saved meanwhile marks its day after.
    stats = UserStats.objects.select_for_update().filter(user=user).first() or UserStats(user=user)
    before = tuple(getattr(stats, field) for field in _STREAK_FIELDS)
    days = set(activity.day_counts(user, activity.BEGINNING, today))
    last = stats.last_active_date
    if last is not None and live_streak(stats, today):
        run = (last - timedelta(days=n) for n in range(stats.current_streak))
        days |= {day for day in run if day <= today}
    found = activity.runs(days, today)
    after = (
        found.current,
        max(stats.longest_streak, found.best),
        max(days) if days else last,
    )
    if save and after != before:
        if stats.pk is None:
            # Nothing was locked: make the row and read again under its lock.
            _locked_stats(user)
            return recount_streak(user, today)
        for field, value in zip(_STREAK_FIELDS, after, strict=True):
            setattr(stats, field, value)
        stats.save(update_fields=_STREAK_FIELDS)
    return before, after


def check_badges(user, criteria_types: Optional[Iterable[str]] = None) -> list[UserBadge]:
    """Evaluate the badge criteria (all, or only these types) and award the newly earned.

    Returns a list of newly created UserBadge instances. The page learns of them by itself
    (new_badges.py), so a caller may leave them.
    """
    stats = get_or_create_stats(user)
    already_earned = set(UserBadge.objects.filter(user=user).values_list("badge_id", flat=True))
    all_badges = Badge.objects.exclude(id__in=already_earned)
    if criteria_types is not None:
        all_badges = all_badges.filter(criteria_type__in=criteria_types)

    new_badges = []
    cache: dict[str, int] = {}
    for badge in all_badges:
        earned = _evaluate_badge(badge, stats, user, cache)
        if earned:
            ub = UserBadge.objects.create(user=user, badge=badge)
            new_badges.append(ub)

    if new_badges:
        transaction.on_commit(partial(tell, user.pk))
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
        return live_streak(stats, _session_date(user))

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
    if badge.criteria_type == "streak_days":
        # A run is earned once done: the best one counts, not only the one going on.
        return max(stats.longest_streak, stats.current_streak) >= badge.criteria_value
    return badge_current_value(badge, stats, user, cache) >= badge.criteria_value


_KNOWN_CRITERIA = {
    "total_xp",
    "level",
    "streak_days",
    "quizzes_completed",
    "perfect_quizzes",
    "ai_conversations",
}
