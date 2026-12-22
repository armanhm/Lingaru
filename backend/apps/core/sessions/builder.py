"""Building one learner's nightly session, step by step, within a nightly AI budget."""

import logging
from datetime import date, datetime, timedelta
from datetime import timezone as dt_timezone
from zoneinfo import ZoneInfo

from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.discover.models import DiscoverCard
from services.weather.bulletin import round_degrees, weather_bulletin
from services.weather.forecast import fetch_forecast

from ..learner.difficulty import effective_level
from ..learner.interests import interest_weights
from ..learner.ranking import new_trap, rank_targets
from ..learner.settle import settle_previous
from ..models import Attempt, DailySession, LearnerProfile
from ..practice.prompts import fallback_practice
from .items import (
    ITEM_COUNT,
    _number,
    fallback_items,
    trap_items,
    without_trap_words,
    write_items_with_ai,
)
from .selection import choose_article_and_word

logger = logging.getLogger(__name__)

DEFAULT_ZONE = "Europe/Paris"
ACTIVE_DAYS = 14
AI_BUDGET_PER_NIGHT = 30
_BUDGET_TTL_SECONDS = 2 * 24 * 60 * 60
DAY_START_HOUR = 3  # a learner's session day runs from 03:00 to 02:59 local


def local_now(user, now: datetime | None = None) -> datetime:
    """The current time (or `now`) in the learner's zone; an invalid zone means Europe/Paris."""
    try:
        zone = ZoneInfo(user.timezone)
    except Exception:
        zone = ZoneInfo(DEFAULT_ZONE)
    return (now or timezone.now()).astimezone(zone)


def session_date(user, now: datetime | None = None) -> date:
    """The learner's session day: it starts at 03:00 local, so 00:30 still belongs to yesterday.

    `now` is the learner's local time (local_now) when the caller already has it.
    """
    local = now if now is not None else local_now(user)
    return (local - timedelta(hours=DAY_START_HOUR)).date()


def mark_seen(user) -> None:
    """Record that the learner loaded their session (widget or Today page): one UPDATE."""
    now = timezone.now()
    if not LearnerProfile.objects.filter(user=user).update(last_seen_at=now):
        profile, created = LearnerProfile.objects.get_or_create(
            user=user, defaults={"last_seen_at": now}
        )
        if not created:  # created by a concurrent request in between
            LearnerProfile.objects.filter(pk=profile.pk).update(last_seen_at=now)


def is_active(user, now) -> bool:
    """An attempt, or a seen or opened session, in the last 14 days.

    "Seen" is any GET /api/core/today/ (the dashboard widget counts); opened sessions
    are kept so learners who opened Today before `last_seen_at` existed stay active.
    """
    since = now - timedelta(days=ACTIVE_DAYS)
    return (
        Attempt.objects.filter(user=user, created_at__gte=since).exists()
        or LearnerProfile.objects.filter(user=user, last_seen_at__gte=since).exists()
        or DailySession.objects.filter(user=user, last_opened_at__gte=since).exists()
    )


def take_ai_budget(now) -> bool:
    """Take one of the night's AI calls (counted per UTC date); False once 30 are gone."""
    day = now.astimezone(dt_timezone.utc).date().isoformat()
    key = f"core:ai-budget:{day}"
    cache.add(key, 0, _BUDGET_TTL_SECONDS)
    try:
        used = cache.incr(key)
    except ValueError:  # expired between add and incr
        cache.add(key, 0, _BUDGET_TTL_SECONDS)
        used = cache.incr(key)
    # A file cache's incr rewrites the key with the default expiry (300 s).
    cache.touch(key, _BUDGET_TTL_SECONDS)
    return used <= AI_BUDGET_PER_NIGHT


def _learner_ai_key(user, local_date: date) -> str:
    return f"core:ai-learner:{user.pk}:{local_date.isoformat()}"


def learner_ai_used(user, local_date: date) -> bool:
    """True when a build already took the learner's AI call for this session day."""
    return cache.get(_learner_ai_key(user, local_date)) is not None


def take_learner_ai_call(user, local_date: date) -> bool:
    """The learner's one AI call for a session day; False when another build already took it.

    Two overlapping builds for the same learner (a slow night, a manual run) never both
    spend an AI call.
    """
    return cache.add(_learner_ai_key(user, local_date), 1, _BUDGET_TTL_SECONDS)


def release_learner_ai_call(user, local_date: date) -> None:
    """Give the day's AI call back, because the build failed before a session was saved."""
    try:
        cache.delete(_learner_ai_key(user, local_date))
    except Exception:
        logger.warning("Could not release the AI slot for user %s", user.pk, exc_info=True)


def _label(point) -> str:
    return point.label_fr or point.key


_REASON_TEXT = {"due": "due for review", "weak": "still weak"}


def _reason_text(target) -> str:
    if target.reason == "came_back":
        return f"came back {target.times} time" + ("" if target.times == 1 else "s")
    return _REASON_TEXT[target.reason]


def _target_steps(recurring, words) -> list[str]:
    steps = []
    if recurring:
        labels = ", ".join(f"{_label(t.point)} ({_reason_text(t)})" for t in recurring)
        steps.append(f"Chose {len(recurring)} to practise: {labels}")
    else:
        steps.append("No recurring mistakes yet")
    if words:
        labels = ", ".join(_label(t.point) for t in words)
        plural = "" if len(words) == 1 else "s"
        steps.append(f"Added {len(words)} new word{plural} at your level: {labels}")
    return steps


def _with_trap_items(items: list[dict], targets) -> tuple[list[dict], int]:
    """The AI's items with the trap targets' approved questions after them, at most 8 in all:
    the last AI items make room. Also returns how many of the AI's items were kept."""
    traps = trap_items(targets)
    if not traps:
        return items, len(items)
    kept = [{k: v for k, v in item.items() if k != "id"} for item in items]
    kept = kept[: max(ITEM_COUNT - len(traps), 0)]
    return _number(kept + traps), len(kept)


def _article_step(article, word, interests) -> str:
    if article is None:
        return "No article available"
    names = dict(DiscoverCard.NEWS_TOPICS)
    topic = names.get(article.topic) or "news"
    text = f"Picked {'an' if topic[0] in 'AEIOU' else 'a'} {topic} article"
    if article.topic in interests and interests[article.topic] >= 1.0:
        text += ", a topic you like"
    if word:
        text += f", which uses '{word}'"
    return text


def _weather(user, local_date: date, steps: list[str]) -> dict | None:
    if user.city_lat is None or user.city_lon is None:
        steps.append("No city set")
        return None
    city = user.city or "your city"
    forecast = fetch_forecast(user.city_lat, user.city_lon, local_date)
    if forecast is None:
        steps.append("Weather unavailable")
        return None
    bulletin = weather_bulletin(forecast, city)
    low, high = round_degrees(forecast["low"]), round_degrees(forecast["high"])
    degrees = f"{low} °C" if low == high else f"from {low} to {high} °C"
    steps.append(f"Weather in {city}: {bulletin['condition']}, {degrees}")
    return {**bulletin, "city": city, "low": forecast["low"], "high": forecast["high"]}


def _items(user, local_date, targets, article, level, now, allow_ai, steps, claimed):
    """`claimed` gets True once this build holds the learner's AI slot for the day."""
    reason = "on demand"
    if allow_ai:
        if learner_ai_used(user, local_date):
            reason = "AI already used for this day"
        elif not take_ai_budget(now):
            reason = "budget reached"
        elif not take_learner_ai_call(user, local_date):
            reason = "AI already used for this day"
        else:
            claimed.append(True)
            # Traps keep their approved questions: the AI never writes one.
            others = [t for t in targets if t.kind != "trap"]
            written = write_items_with_ai(others, article, level)
            if written is not None:
                items, examples, practice = written
                items, written_count = _with_trap_items(items, targets)
                plural = "" if written_count == 1 else "s"
                steps.append(f"Wrote {written_count} question{plural}")
                return (
                    "full",
                    items,
                    examples,
                    practice or fallback_practice(targets, article, level),
                )
            reason = "AI unavailable"
    steps.append(f"Used saved questions ({reason})")
    return (
        "fallback",
        fallback_items(targets, article, level),
        [],
        fallback_practice(targets, article, level),
    )


def build_session(user, local_date: date, *, allow_ai: bool = True) -> DailySession:
    """The learner's session for a local date; built once, later calls return it."""
    existing = DailySession.objects.filter(user=user, date=local_date).first()
    if existing is not None:
        return existing

    claimed: list[bool] = []
    try:
        return _build(user, local_date, allow_ai, claimed)
    except Exception:
        if claimed:  # no session row was saved, so the next run may still use the AI call
            release_learner_ai_call(user, local_date)
        raise


def _settle(user, local_date: date) -> list[str]:
    """Settle earlier sessions in a savepoint; a failure is logged and the build goes on."""
    try:
        with transaction.atomic():
            return settle_previous(user, local_date)
    except Exception:
        logger.exception("Settling the previous session failed", extra={"user_id": user.pk})
        return []


def _build(user, local_date: date, allow_ai: bool, claimed: list[bool]) -> DailySession:
    now = local_now(user)
    steps = _settle(user, local_date)
    level = effective_level(user)
    recurring, new_words = rank_targets(user, now, level)
    trap = new_trap(user, now, level, f"{user.pk}:{local_date}")
    if trap is not None:
        new_words = new_words[:-1]  # the trap takes the last new-word slot
    chosen = recurring + new_words + ([trap] if trap else [])
    kept = {p.pk for p in without_trap_words([t.point for t in chosen])}
    recurring, new_words = (
        [t for t in group if t.point.pk in kept] for group in (recurring, new_words)
    )
    kept_targets = [t for t in chosen if t.point.pk in kept]
    targets = [t.point for t in kept_targets]
    steps.extend(_target_steps(recurring, new_words))
    if trap is not None:
        steps.append(f"Added a trap: {trap.point.trap.title}")
    interests = interest_weights(user)
    article, word = choose_article_and_word(user, targets, now, interests)
    steps.append(_article_step(article, word, interests))
    weather = _weather(user, local_date, steps)
    status, items, examples, practice = _items(
        user, local_date, targets, article, level, now, allow_ai, steps, claimed
    )

    target_reasons = {t.point.key: t.reason for t in kept_targets}
    from ..home import pick_daily_item

    daily_pick = pick_daily_item(
        user,
        local_date,
        targets,
        target_reasons,
        level,
        article_id=article.id if article is not None else None,
    )

    try:
        with transaction.atomic():
            session = DailySession.objects.create(
                user=user,
                date=local_date,
                status=status,
                article=article,
                weather=weather,
                items=items,
                examples=examples,
                practice=practice,
                steps=steps,
                returning_mistakes=sum(1 for t in recurring if t.reason == "came_back"),
                target_reasons=target_reasons,
                daily_pick=daily_pick,
            )
            session.targets.set(targets)
    except IntegrityError:
        return DailySession.objects.get(user=user, date=local_date)
    return session
