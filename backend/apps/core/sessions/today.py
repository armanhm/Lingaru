"""The Today page: what the learner may see, and checking the answers they give."""

from django.db import transaction

from apps.gamification.services import safe_check_streak

from ..attempts import record_attempt
from ..followups.hints import hint_given
from ..grading import (
    MAX_ANSWER_LENGTH,
    Strictness,
    Verdict,
    answers_match,
    check_choice,
    check_typed_grammar,
    normalize,
)
from ..models import DailySession, MapPoint
from ..spotting import unspotted_drill_answers


def parse_boolean(value) -> bool | None:
    if isinstance(value, bool):
        return value
    if isinstance(value, str) and value.strip().lower() in ("true", "false"):
        return value.strip().lower() == "true"
    return None


def _on_grammar(item: dict) -> bool:
    """Whether the item practises a grammar point (a drill, or a question the AI wrote
    for one). Read from its points, so items stored before #309 count too."""
    return any(str(key).startswith("grammar:") for key in item.get("points") or [])


def judge(item: dict, given) -> Verdict | None:
    """The verdict on an answer; None when it is not a valid answer for this item.

    A short answer on a grammar point is checked as in the grammar drills; the other
    short answers (words, traps, bank questions) count accents."""
    if isinstance(given, str) and len(given) > MAX_ANSWER_LENGTH:
        return None
    if item["kind"] == "true_false":
        parsed = parse_boolean(given)
        return None if parsed is None else Verdict(parsed == item["correct"])
    if not isinstance(given, str) or not normalize(given):
        return None
    if item["kind"] != "short":
        return check_choice(given, item["correct"])
    accepted = item.get("accept") or [item["correct"]]
    if _on_grammar(item):
        return check_typed_grammar(given, accepted)
    return Verdict(any(answers_match(given, a, strictness=Strictness.NORMALIZED) for a in accepted))


def check_answer(item: dict, given) -> bool | None:
    """Whether the answer is right; None when it is not a valid answer for this item."""
    verdict = judge(item, given)
    return None if verdict is None else verdict.correct


def summary(session) -> dict:
    """Answered, total and right answers; "helped" is how many right answers had help."""
    answers = session.answers or {}
    return {
        "answered": len(answers),
        "total": len(session.items),
        "score": sum(1 for a in answers.values() if a.get("correct")),
        "helped": sum(1 for a in answers.values() if a.get("correct") and a.get("helped")),
    }


def flat_summary(session: DailySession) -> dict:
    """summary() for the flat Today responses, where "helped" is the answer's own flag:
    the count of right answers with help goes out as "helped_right"."""
    counts = summary(session)
    counts["helped_right"] = counts.pop("helped")
    return counts


def public_item(item: dict, answer: dict | None) -> dict:
    """An item as the learner sees it: no solution until it has been answered."""
    shown = {k: item[k] for k in ("id", "kind", "prompt", "options", "lang", "skill") if k in item}
    if answer is not None:
        shown["answer"] = answer
    return shown


def spot_flag(item: dict, is_correct: bool) -> bool:
    """Whether a wrong answer to this item may be spotted for traps: the item's "spot"
    flag (False for spot-the-error and reorder drills)."""
    if "spot" in item:
        return item["spot"]
    if is_correct is not False:
        return True
    # Items stored before they carried the flag: look the drill up.
    answer = (item["prompt"], str(item["correct"]).strip())
    return answer not in unspotted_drill_answers(item["prompt"])


def minutes(session: DailySession) -> int:
    kinds = {i.get("id") for i in session.practice or []}
    return (
        (2 if session.article_id else 0)
        + (1 if session.weather else 0)
        + len(session.items)
        + (5 if "w1" in kinds else 0)
        + (2 if "s1" in kinds else 0)
    )


class UnknownItem(Exception):
    pass


class InvalidAnswer(Exception):
    pass


class UnknownSession(Exception):
    pass


def answer_item(session_id: int, user, item_id: str, given) -> tuple[DailySession, dict]:
    """Check and store one answer; a repeated answer returns the first result untouched."""
    with transaction.atomic():
        try:
            session = DailySession.objects.select_for_update().get(pk=session_id, user=user)
        except DailySession.DoesNotExist:
            raise UnknownSession(session_id) from None
        item = next((i for i in session.items if i.get("id") == item_id), None)
        if item is None:
            raise UnknownItem(item_id)
        stored = (session.answers or {}).get(item_id)
        if stored is not None:
            return session, stored
        verdict = judge(item, given)
        if verdict is None:
            raise InvalidAnswer(item_id)
        is_correct = verdict.correct
        given_value = parse_boolean(given) if item["kind"] == "true_false" else given
        helped = hint_given(user, daily_session=session, item_id=item_id)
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
        points = MapPoint.objects.filter(key__in=item.get("points") or [])
        record_attempt(
            user,
            source="core_session",
            source_ref=f"session:{session.id}:{item_id}",
            skill=item.get("skill") or "structures",
            is_correct=is_correct,
            score=1.0 if is_correct else 0.0,
            prompt=item["prompt"],
            user_answer=str(given_value),
            expected_answer=str(item["correct"]),
            points=points,
            spot=spot_flag(item, is_correct),
            helped=helped,
        )
        session.answers = {**(session.answers or {}), item_id: result}
        session.save(update_fields=["answers"])
        safe_check_streak(user)
        return session, result
