"""Review sessions: started from Today at any time, built at once from existing content.

A review practises the learner's due mistakes and the words and traps the morning
sessions taught them (or, on request, their weakest practised points). No AI is asked:
grammar points use the booster drills, words a bank question or a translation of their
labels, traps their own approved questions. Answers are checked and recorded on the
server, as in the morning session.
"""

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.content.models import Question
from apps.gamification.services import safe_check_streak

from ..attempts import record_attempt
from ..followups.hints import hint_given
from ..learner.feedback import set_not_useful
from ..learner.ranking import score_state
from ..lemmas import normalize_lemma
from ..models import DailySession, LearnerPointState, MapPoint, ReviewSession
from .builder import local_now, session_date
from .items import (
    QUESTION_SCAN_LIMIT,
    TRANSLATE_PREFIX,
    _grammar_items,
    _number,
    _question_item,
    english_variants,
    trap_items,
    without_trap_words,
    word_forms,
)
from .today import (
    InvalidAnswer,
    UnknownItem,
    judge,
    parse_boolean,
    public_item,
    spot_flag,
    summary,
)

MAX_REVIEW_ITEMS = 8
WEAKEST_POOL = 50
UPCOMING_POOL = 50
MODES = ("due", "weakest")
QUESTIONS_PER_WORD = 3  # bank questions kept per word, in case the first is unusable
REVIEW_KINDS = Q(point__kind__in=("word", "grammar")) | Q(
    point__kind="trap", point__trap__active=True
)


class NothingToReview(Exception):
    pass


class UnknownReview(Exception):
    pass


# ---------------------------------------------------------------- what goes in


def _eligible(user, now):
    """States a due review may hold once due: words, grammar and active traps, not
    cooling down, that the learner got wrong or (words and traps) were taught on purpose
    as a morning session target."""
    taught = DailySession.targets.through.objects.filter(dailysession__user=user).values(
        "mappoint_id"
    )
    return (
        LearnerPointState.objects.filter(user=user)
        .filter(REVIEW_KINDS)
        .exclude(cooldown_until__gt=now)
        .filter(
            Q(last_mistake_at__isnull=False)
            | Q(point__kind__in=("word", "trap"), point_id__in=taught)
        )
    )


def candidates(user, now) -> list[LearnerPointState]:
    """The due review candidates, best first (slice 3a's score without the recent-session
    penalty: review is meant to repeat), ties by key. One query."""
    states = list(_eligible(user, now).filter(due_at__lte=now).select_related("point", "user"))
    states.sort(key=lambda s: (-score_state(s, now)[0], s.point.key))
    return states


def _weakest(user, now) -> list[LearnerPointState]:
    """The first WEAKEST_POOL practised points not cooling down: lowest strength, then
    highest mistake weight. One query."""
    return list(
        LearnerPointState.objects.filter(user=user, attempts__gt=0)
        .filter(REVIEW_KINDS)
        .exclude(cooldown_until__gt=now)
        .select_related("point")
        .order_by("strength", "-mistake_weight", "point__key")[:WEAKEST_POOL]
    )


# ---------------------------------------------------------------- questions


def _grammar_questions(points) -> dict[int, dict]:
    """The first booster drill of each grammar point's topic. One query."""
    by_key = {p.key: p.pk for p in points}
    built = {}
    for item in _grammar_items(points):
        pk = by_key[item["points"][0]]
        built.setdefault(pk, item)
    return built


def _word_questions(points) -> dict[int, dict]:
    """A bank question whose answer is the word (matched as the morning fallback does),
    else a translation of its labels when it has an English one. Two queries at most."""
    built = {}
    forms = word_forms(points)
    if forms:
        rows = (
            Question.objects.filter(language="fr", type__in=["mcq", "fill_blank"])
            .order_by("id")
            .values_list("id", "correct_answer")[:QUESTION_SCAN_LIMIT]
        )
        matched: dict[int, list[int]] = {}
        for question_id, answer in rows:
            point = forms.get(normalize_lemma(answer))
            if point is not None:
                ids = matched.setdefault(point.pk, [])
                if len(ids) < QUESTIONS_PER_WORD:
                    ids.append(question_id)
        if matched:
            questions = Question.objects.in_bulk([i for ids in matched.values() for i in ids])
            keys = {p.pk: p.key for p in points}
            for pk, ids in matched.items():
                for question_id in ids:
                    # The answer is the French word itself, so the options are French.
                    item = _question_item(questions[question_id], [keys[pk]], lang="fr")
                    if item:
                        built[pk] = item
                        break
    for point in points:
        english = (point.label_en or "").strip()
        if point.pk not in built and english:
            built[point.pk] = {
                "kind": "short",
                "prompt": f"{TRANSLATE_PREFIX}{point.label_fr}",
                "correct": english,
                "accept": english_variants(english),
                "explanation": "",
                "points": [point.key],
                "skill": "reading",
            }
    return built


def _trap_questions(points) -> dict[int, dict]:
    """Each active trap's first approved question. One query."""
    by_key = {p.key: p.pk for p in points}
    return {by_key[item["points"][0]]: item for item in trap_items(points)}


def buildable(points) -> dict[int, dict]:
    """Point pk to its first question, for the points a question exists for. At most four
    queries, whatever the number of points.

    Every item carries its "spot" flag (False only for spot-the-error and reorder drills),
    so answering never needs the drill lookup kept for items stored without it."""
    by_kind: dict[str, list[MapPoint]] = {}
    for point in points:
        by_kind.setdefault(point.kind, []).append(point)
    built = {}
    for kind, build in (
        ("grammar", _grammar_questions),
        ("word", _word_questions),
        ("trap", _trap_questions),
    ):
        if by_kind.get(kind):
            built.update(build(by_kind[kind]))
    for item in built.values():
        item.setdefault("spot", True)
    return built


# ---------------------------------------------------------------- Today's line


def _today(user, now):
    return session_date(user, local_now(user, now))


def _open_review(user, now) -> ReviewSession | None:
    """Today's latest unfinished review, if any."""
    for review in ReviewSession.objects.filter(user=user, date=_today(user, now)):
        if len(review.answers or {}) < len(review.items):
            return review
    return None


def _due_count(user, now) -> int:
    states = candidates(user, now)
    return len(buildable([s.point for s in states]))


def _next_due_at(user, now):
    """When the next point a question can be built for falls due, looking at the first
    UPCOMING_POOL eligible points to fall due. At most five queries."""
    upcoming = list(
        _eligible(user, now)
        .filter(due_at__gt=now)
        .select_related("point")
        .order_by("due_at", "point__key")[:UPCOMING_POOL]
    )
    built = buildable([s.point for s in upcoming])
    return next((s.due_at for s in upcoming if s.point.pk in built), None)


def due_summary(user, now) -> dict:
    """What Today's review line needs. `due` counts only points a question can be built
    for, and `next_due_at` is when the next such point falls due; `has_practised` says
    whether a review of the weakest points could be built."""
    upcoming = _next_due_at(user, now)
    weakest = _weakest(user, now)
    open_review = _open_review(user, now)
    return {
        "due": _due_count(user, now),
        "next_due_at": upcoming.isoformat() if upcoming else None,
        "has_practised": bool(buildable([s.point for s in weakest])),
        "open_review_id": open_review.id if open_review else None,
    }


# ---------------------------------------------------------------- starting


def _plural(count: int, word: str) -> str:
    return f"{count} {word}{'' if count == 1 else 's'}"


def _pick(states, now) -> tuple[list[dict], list[LearnerPointState], int]:
    """Up to MAX_REVIEW_ITEMS items, one per point, unique prompts, in the states' order;
    never a trap together with a word that is one of its French wrong forms. Also returns
    how many of the states a question exists for (Today's line counts the same)."""
    built = buildable([s.point for s in states])
    states = [s for s in states if s.point.pk in built]
    kept = {p.pk for p in without_trap_words([s.point for s in states])}
    items, chosen, seen = [], [], set()
    for state in states:
        item = built[state.point.pk]
        if state.point.pk not in kept or item["prompt"] in seen:
            continue
        seen.add(item["prompt"])
        items.append(item)
        chosen.append(state)
        if len(items) == MAX_REVIEW_ITEMS:
            break
    return items, chosen, len(states)


def _due_steps(found: int, chosen, now) -> list[str]:
    """`found` is every due point a question exists for; `chosen` the ones in the review."""
    first = f"Found {_plural(found, 'due point')}"
    if found > len(chosen):
        first += f", practising {len(chosen)}"
    steps = [first]
    came_back = sum(1 for s in chosen if score_state(s, now)[1] == "came_back")
    if came_back:
        steps.append(f"{came_back} came back from your mistakes")
    traps = sum(1 for s in chosen if s.point.kind == "trap")
    if traps:
        steps.append(f"{_plural(traps, 'trap')} to practise again")
    return steps


def start_review(user, mode: str) -> ReviewSession:
    """Resume today's unfinished review (any mode), else build a new one."""
    if mode not in MODES:
        raise ValueError(f"mode must be one of {MODES}")
    now = timezone.now()
    with transaction.atomic():
        # One start at a time per learner, so a double tap cannot build two reviews.
        get_user_model().objects.select_for_update().filter(pk=user.pk).first()
        open_review = _open_review(user, now)
        if open_review is not None:
            return open_review
        due_found = None
        if mode == "due":
            items, chosen, due_found = _pick(candidates(user, now), now)
            steps = _due_steps(due_found, chosen, now)
        else:
            items, chosen, _ = _pick(_weakest(user, now), now)
            steps = [f"Picked your {_plural(len(chosen), 'weakest point')}"]
        if not items:
            raise NothingToReview()
        return ReviewSession.objects.create(
            user=user,
            date=_today(user, now),
            mode=mode,
            items=_number(items),
            steps=steps,
            due_found=due_found,
        )


# ---------------------------------------------------------------- answering


def _locked_review(review_id, user) -> ReviewSession:
    try:
        return ReviewSession.objects.select_for_update().get(pk=review_id, user=user)
    except ReviewSession.DoesNotExist:
        raise UnknownReview(review_id) from None


def answer_review_item(review_id: int, user, item_id: str, given) -> tuple[ReviewSession, dict]:
    """Check and store one answer; a repeated answer returns the first result untouched."""
    with transaction.atomic():
        review = _locked_review(review_id, user)
        item = next((i for i in review.items if i.get("id") == item_id), None)
        if item is None:
            raise UnknownItem(item_id)
        stored = (review.answers or {}).get(item_id)
        if stored is not None:
            return review, stored
        verdict = judge(item, given)
        if verdict is None:
            raise InvalidAnswer(item_id)
        is_correct = verdict.correct
        given_value = parse_boolean(given) if item["kind"] == "true_false" else given
        helped = hint_given(user, review_session=review, item_id=item_id)
        result = {
            "given": given_value,
            "correct": is_correct,
            "expected": item["correct"],
            "explanation": item.get("explanation", ""),
            "helped": helped,
        }
        if verdict.spelling:
            result["spelling"] = verdict.spelling
        if item.get("trap_title"):
            result["trap_title"] = item["trap_title"]
        record_attempt(
            user,
            source="core_review",
            source_ref=f"review:{review.id}:{item_id}",
            skill=item.get("skill") or "structures",
            is_correct=is_correct,
            score=1.0 if is_correct else 0.0,
            prompt=item["prompt"],
            user_answer=str(given_value),
            expected_answer=str(item["correct"]),
            points=MapPoint.objects.filter(key__in=item.get("points") or []),
            spot=spot_flag(item, is_correct),
            helped=helped,
        )
        review.answers = {**(review.answers or {}), item_id: result}
        review.save(update_fields=["answers"])
        safe_check_streak(user)
        return review, result


def review_feedback(review_id: int, user, item_id: str, value: bool) -> dict:
    """ "Not useful" on an answered item: its point cools down for 14 days; undoing restores
    exactly what it replaced. Review has no rating and no topic signal."""
    with transaction.atomic():
        review = _locked_review(review_id, user)
        feedback = dict(review.feedback or {})
        set_not_useful(user, review, feedback, item_id, value)
        review.feedback = feedback
        review.save(update_fields=["feedback"])
        return feedback_view(review)


def feedback_view(review) -> dict:
    return {"not_useful": list((review.feedback or {}).get("not_useful") or [])}


def review_payload(review, user) -> dict:
    """The review as the page may see it: no solution until an item is answered."""
    answers = review.answers or {}
    return {
        "id": review.id,
        "mode": review.mode,
        "date": review.date.isoformat(),
        "items": [public_item(i, answers.get(i.get("id"))) for i in review.items],
        "steps": review.steps,
        "summary": summary(review),
        "feedback": feedback_view(review),
        "still_due": _due_count(user, timezone.now()),
        "due_found": review.due_found,
    }
