"""Aggregated Today home data: daily goal estimate, rhythm and frozen daily pick."""

import logging
import random
import re
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.db.models import Count, Q
from django.utils import timezone

from apps.agents.models import Agent
from apps.agents.serializers import apply_en_overrides_for_user
from apps.content.models import Vocabulary
from apps.discover.models import DiscoverCard
from apps.gamification.services import get_or_create_stats, live_streak
from apps.gamification.trend import WINDOW_DAYS, learner_zone
from apps.progress.models import SRSCard
from apps.progress.services import cards_in_language
from apps.progress.words import fold_word
from apps.users.models import is_tcf_learner

from . import activity
from .dashboard.compass import load_compass
from .dashboard.days import build_days
from .dashboard.path import load_path
from .learner.difficulty import effective_level
from .map_builder import LEVELS as DIFFICULTY_TO_CEFR
from .models import Attempt, DailySession, LearnerPointState, PracticeAnswer, Trap
from .report.build import build_report
from .sessions import review

logger = logging.getLogger(__name__)

# Fixed per-activity weights (minutes) named in the Phase 2 spec.
READING_ARTICLE_MINUTES = 2.0
READING_WEATHER_MINUTES = 1.0
SESSION_ITEM_MINUTES = 1.0
PRACTICE_MINUTES = {"write": 5.0, "speak": 2.0}
LONG_ATTEMPT_SOURCES = frozenset({"exam", "dictation", "pronunciation"})
LONG_ATTEMPT_MINUTES = 1.0
SHORT_ATTEMPT_MINUTES = 0.5
SESSION_ATTEMPT_SOURCES = frozenset({"core_session", "core_write", "core_speak"})

CEFR_TO_DIFFICULTY = {cefr: diff for diff, cefr in DIFFICULTY_TO_CEFR.items()}
CEFR_TO_DIFFICULTY["C2"] = 5

_FRENCH_ARTICLE = re.compile(r"^(?:(?:le|la|les|un|une|des|se)\s+|(?:l|s)')", re.IGNORECASE)


def _strip_article(text: str) -> str:
    return _FRENCH_ARTICLE.sub("", (text or "").strip()).strip()


def _match_vocabulary(headword: str, language: str = "fr") -> Vocabulary | None:
    """Find a shared Vocabulary row matching a French word, with or without its article."""
    cleaned = (headword or "").strip()
    if not cleaned:
        return None
    bare = _strip_article(cleaned)
    query = Q(french__iexact=cleaned)
    if bare and bare.lower() != cleaned.lower():
        query |= Q(french__iexact=bare)
    return (
        Vocabulary.objects.filter(language=language)
        .filter(query)
        .only("id", "lesson_id", "french", "english", "pronunciation", "example_sentence")
        .order_by("id")
        .first()
    )


def _fallback_vocabulary(user_id: int, local_date: date, level: str) -> Vocabulary | None:
    """Deterministic level-matched French vocabulary pick for one learner and session day."""
    diff = CEFR_TO_DIFFICULTY.get(level)
    qs = Vocabulary.objects.filter(language="fr")
    ids = list(
        qs.filter(lesson__topic__difficulty_level=diff).order_by("id").values_list("id", flat=True)
        if diff is not None
        else []
    )
    if not ids:
        ids = list(qs.order_by("id").values_list("id", flat=True))
    if not ids:
        return None
    chosen_id = random.Random(f"{user_id}:{local_date.isoformat()}").choice(ids)
    return (
        Vocabulary.objects.filter(pk=chosen_id)
        .only("id", "lesson_id", "french", "english", "pronunciation", "example_sentence")
        .first()
    )


def pick_daily_item(
    user,
    local_date: date,
    targets,
    target_reasons: dict,
    level: str,
    *,
    article_id: int | None = None,
) -> dict | None:
    """Choose the frozen personalized Word or Trap of the day at session build time.

    Priority: active Trap in today's targets > Word in today's targets > deterministic
    level-matched Vocabulary row. Returns None only if the database has no targets and
    no French vocabulary rows.
    """
    reasons = target_reasons or {}

    # 1. Active trap targeted in today's session.
    trap_points = [p for p in targets if p.kind == "trap"]
    if trap_points:
        traps_by_point = {
            t.point_id: t
            for t in Trap.objects.filter(point_id__in=[p.pk for p in trap_points], active=True)
        }
        for point in trap_points:
            trap = traps_by_point.get(point.pk)
            if trap is not None:
                return {
                    "kind": "trap",
                    "point_key": point.key,
                    "headword": point.label_fr,
                    "meaning": point.label_en,
                    "title": trap.title,
                    "explanation": trap.explanation,
                    "pairs": trap.pairs or [],
                    "reason": reasons.get(point.key, "new_trap"),
                }

    # 2. Word targeted in today's session, enriched from Vocabulary when available.
    for point in targets:
        if point.kind != "word" or not point.label_fr:
            continue
        vocab = _match_vocabulary(point.label_fr, language="fr")
        source = "lesson" if vocab is not None else ("news" if article_id else None)
        source_id = vocab.lesson_id if vocab is not None else article_id
        return {
            "kind": "word",
            "point_key": point.key,
            "vocab_id": vocab.id if vocab is not None else None,
            "headword": point.label_fr,
            "meaning": point.label_en or (vocab.english if vocab is not None else ""),
            "pronunciation": vocab.pronunciation if vocab is not None else "",
            "example": vocab.example_sentence if vocab is not None else "",
            "source": source,
            "source_id": source_id,
            "reason": reasons.get(point.key, "new_word"),
        }

    # 3. Deterministic level-matched vocabulary fallback.
    vocab = _fallback_vocabulary(user.pk, local_date, level)
    if vocab is None:
        return None
    return {
        "kind": "word",
        "point_key": None,
        "vocab_id": vocab.id,
        "headword": vocab.french,
        "meaning": vocab.english,
        "pronunciation": vocab.pronunciation,
        "example": vocab.example_sentence,
        "source": "lesson",
        "source_id": vocab.lesson_id,
        "reason": "at_your_level",
    }


def _is_saved_to_srs(user, pick: dict | None) -> bool:
    if not pick or pick.get("kind") != "word":
        return False
    vocab_id = pick.get("vocab_id")
    key = fold_word(pick.get("headword") or "")
    query = Q()
    if vocab_id is not None:
        query |= Q(vocabulary_id=vocab_id)
    if key:
        query |= Q(vocabulary__isnull=True, language=user.target_language, word_key=key)
    if not query:
        return False
    return SRSCard.objects.filter(user=user).filter(query).exists()


def session_day_start(user, local_date: date) -> datetime:
    """03:00 local time opening the learner's current session day."""
    from .sessions.builder import DAY_START_HOUR, DEFAULT_ZONE

    try:
        zone = ZoneInfo(user.timezone)
    except Exception:
        zone = ZoneInfo(DEFAULT_ZONE)
    return datetime.combine(local_date, time(hour=DAY_START_HOUR), tzinfo=zone)


def estimate_daily_goal(user, session: DailySession | None, local_date: date) -> dict:
    """Approximate minutes practised today from fixed per-activity weights.

    Without today's session (not built yet) only the non-session attempts count.
    """
    goal_minutes = user.daily_goal_minutes or 15
    answered_count = len(session.answers or {}) if session is not None else 0
    practice_kinds = (
        list(
            PracticeAnswer.objects.filter(session=session)
            .exclude(status="skipped")
            .values_list("kind", flat=True)
        )
        if session is not None
        else []
    )

    started = answered_count > 0 or bool(practice_kinds)
    reading = 0.0
    if started:
        if session.article_id is not None:
            reading = READING_ARTICLE_MINUTES
        elif session.weather:
            reading = READING_WEATHER_MINUTES

    session_minutes = (
        reading
        + answered_count * SESSION_ITEM_MINUTES
        + sum(PRACTICE_MINUTES.get(kind, 0.0) for kind in practice_kinds)
    )

    since = session_day_start(user, local_date)
    attempt_counts = (
        Attempt.objects.filter(user=user, created_at__gte=since)
        .exclude(source__in=SESSION_ATTEMPT_SOURCES)
        .aggregate(
            long_n=Count("id", filter=Q(source__in=LONG_ATTEMPT_SOURCES)),
            short_n=Count("id", filter=~Q(source__in=LONG_ATTEMPT_SOURCES)),
        )
    )
    long_n = attempt_counts["long_n"] or 0
    short_n = attempt_counts["short_n"] or 0

    total_minutes = (
        session_minutes + long_n * LONG_ATTEMPT_MINUTES + short_n * SHORT_ATTEMPT_MINUTES
    )
    estimated = round(total_minutes)
    activities_today = answered_count + len(practice_kinds) + long_n + short_n

    return {
        "goal_minutes": goal_minutes,
        "estimated_minutes": estimated,
        "activities_today": activities_today,
        "goal_reached": goal_minutes > 0 and estimated >= goal_minutes,
    }


def _ensure_daily_pick(user, session: DailySession, local_date: date) -> dict | None:
    """Return today's frozen daily_pick, computing and persisting it once for pre-0017 sessions."""
    if session.daily_pick is not None:
        return dict(session.daily_pick)
    targets = list(session.targets.all())
    pick = pick_daily_item(
        user,
        local_date,
        targets,
        session.target_reasons or {},
        effective_level(user),
        article_id=session.article_id,
    )
    if pick is not None:
        session.daily_pick = pick
        session.save(update_fields=["daily_pick"])
        return dict(pick)
    return None


def build_readiness(user, now: datetime) -> dict | None:
    """Build the Readiness widget payload.

    TCF learners reuse apps.core.report.build.build_report directly so exam
    status and section bands never diverge from /report. Non-TCF French
    learners get their top 2 weakest practised points, or None (the widget
    hides itself) until they have practised one.
    """
    if is_tcf_learner(user):
        report = build_report(user, now)
        return {
            "kind": "tcf",
            "target": report["target"],
            "exam_date": report["exam_date"],
            "weeks_left": report["weeks_left"],
            "overall": report["overall"],
            "sections": report["sections"],
        }

    states = list(
        LearnerPointState.objects.filter(
            user=user,
            attempts__gte=1,
            point__kind__in=("grammar", "word", "trap"),
        )
        .select_related("point", "point__grammar_topic")
        .order_by("strength", "point__key")[:2]
    )
    if not states:
        return None
    return {
        "kind": "points",
        "weakest": [
            {
                "key": s.point.key,
                "label_fr": s.point.label_fr,
                "label_en": s.point.label_en,
                "kind": s.point.kind,
                "strength": round(s.strength, 2),
                "grammar_slug": s.point.grammar_topic.slug if s.point.grammar_topic_id else None,
            }
            for s in states
        ],
    }


def build_quick_ask(user, session: DailySession | None) -> dict:
    """Build fixed session-grounded prompt descriptors and active agent shortcuts (no emojis).

    Before today's session is built there are no session suggestions, only the agents.
    """
    suggestions = []
    targets = (
        list(session.targets.order_by("id").only("id", "kind", "label_fr")[:4])
        if session is not None
        else []
    )
    preferred = next(
        (t for t in targets if t.kind in ("grammar", "trap") and t.label_fr),
        next((t for t in targets if t.label_fr), None),
    )
    if preferred is not None:
        suggestions.append({"kind": "explain_point", "label": preferred.label_fr})

    if session is not None and session.article_id is not None:
        title = (
            DiscoverCard.objects.filter(pk=session.article_id)
            .values_list("title", flat=True)
            .first()
        )
        if title:
            suggestions.append({"kind": "article_discussion", "label": title})

    # Names and taglines in the language the /agents gallery shows this learner.
    agents = [
        apply_en_overrides_for_user(
            agent, {"slug": agent.slug, "name": agent.name, "tagline": agent.tagline}, user
        )
        for agent in Agent.objects.filter(is_active=True)
        .order_by("order", "name")
        .only("slug", "name", "name_en", "tagline", "tagline_en")[:3]
    ]
    return {"suggestions": suggestions[:2], "agents": agents}


# The parts of the page that may fail on their own, in page order.
PARTS = ("path", "compass", "days")


def _part(failed: set, names: tuple, build):
    """What `build` gives, or None when it fails, with the parts of the page this costs added to
    `failed`: a failure never hides the other parts, nor looks like a new learner. The error's
    type only is logged, for a database message may hold the learner's text."""
    try:
        return build()
    except Exception as exc:
        logger.error("Home part %s failed: %s", ", ".join(names), type(exc).__name__)
        failed.update(names)
        return None


def build_home(user, now: datetime | None = None) -> dict:
    """Build the GET /api/core/home/ payload for a French learner without opening Today.

    Read-only on sessions: it never builds today's DailySession (a build may fetch the
    forecast; GET /api/core/today/ builds it). Until the session exists, daily_pick is
    None and the daily goal counts only recorded non-session attempts.
    """
    from .sessions.builder import mark_seen, session_date

    now = now or timezone.now()
    local_date = session_date(user, now.astimezone(learner_zone(user)))
    session = DailySession.objects.filter(user=user, date=local_date).first()
    mark_seen(user)

    daily_goal = estimate_daily_goal(user, session, local_date)

    pick = _ensure_daily_pick(user, session, local_date) if session is not None else None
    if pick is not None and pick.get("kind") == "word":
        pick["saved_to_srs"] = _is_saved_to_srs(user, pick)

    stats = get_or_create_stats(user)
    srs_due = (
        SRSCard.objects.filter(user=user, next_review_at__lte=now)
        .filter(cards_in_language(user.target_language))
        .count()
    )
    core_review = review.due_summary(user, now)
    failed: set[str] = set()
    # The last seven session days, today's included.
    week = [local_date - timedelta(days=n) for n in range(WINDOW_DAYS - 1, -1, -1)]
    # Every active day so far: the week, the path and the days read it.
    history = _part(
        failed,
        ("path", "days"),
        lambda: activity.day_counts(user, activity.BEGINNING, local_date),
    )
    xp = activity.xp_by_day(user, week[0], local_date)
    path = days = None
    week_days = []  # none, rather than days called inactive, when the history was not read
    if history is not None:
        best = stats.longest_streak
        week_days = [
            {"date": day.isoformat(), "active": day in history, "xp": xp.get(day, 0)}
            for day in week
        ]
        path = _part(failed, ("path",), lambda: load_path(user, now, local_date, history, best))
        days = _part(failed, ("days",), lambda: build_days(history, local_date, best))
    compass = _part(failed, ("compass",), lambda: load_compass(user, local_date))

    return {
        "date": local_date.isoformat(),
        "daily_goal": daily_goal,
        "rhythm": {
            "streak": live_streak(stats, local_date),
            "longest_streak": stats.longest_streak,
            "srs_due": srs_due,
            "core_review": core_review,
            "week_xp": sum(xp.values()),
            "week_days": week_days,
        },
        "daily_pick": pick,
        "readiness": build_readiness(user, now),
        "quick_ask": build_quick_ask(user, session),
        "path": path,
        "compass": compass,
        "days": days,
        "failed": [part for part in PARTS if part in failed],
    }
