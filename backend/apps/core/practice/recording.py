"""Recording a writing or speaking mark as attempts: one for the whole answer (the report),
one per map point the mark touched (the learner model)."""

from ..attempts import record_attempt
from ..models import MapPoint, PracticeAnswer
from .marking import MAX_SCORE, item_for

SOURCES = {"write": "core_write", "speak": "core_speak"}
SKILLS = {"write": "writing", "speak": "speaking"}
PASS_SCORE = 14  # 70%, the report's exam pass mark


def _touched(mark: dict, target_key: str | None, given: str) -> dict:
    """key -> (is_correct, user_answer, expected_answer): each point once."""
    touched = {}
    for fix in mark.get("corrections") or []:
        key = fix.get("point")
        if key and key not in touched:
            touched[key] = (False, fix["original"], fix["corrected"])
    used = mark.get("target_used")
    if target_key and target_key not in touched and isinstance(used, bool):
        touched[target_key] = (used, given, "")
    return touched


def record_mark(answer: PracticeAnswer, mark: dict) -> None:
    """Idempotent: every attempt has its own source_ref. A mark with no score records nothing."""
    score = mark.get("score")
    if score is None:
        return
    item = item_for(answer) or {}
    source = SOURCES[answer.kind]
    prompt = item.get("prompt", "")
    ref = f"practice:{answer.id}"
    record_attempt(
        answer.user,
        source=source,
        source_ref=ref,
        skill=item.get("skill") or SKILLS[answer.kind],
        is_correct=score >= PASS_SCORE,
        score=score / MAX_SCORE,
        prompt=prompt,
        user_answer=answer.given,
        spot=False,
        helped=False,
        level=mark.get("level") or "",
    )

    target_keys = item.get("points") or []
    touched = _touched(mark, target_keys[0] if target_keys else None, answer.given)
    points = {p.key: p for p in MapPoint.objects.filter(key__in=touched)}
    for key, (is_correct, user_answer, expected) in touched.items():
        point = points.get(key)
        if point is None:
            continue
        record_attempt(
            answer.user,
            source=source,
            source_ref=f"{ref}:{key}",
            skill="structures",
            is_correct=is_correct,
            prompt=prompt,
            user_answer=user_answer,
            expected_answer=expected,
            points=[point],
            spot=False,
        )
