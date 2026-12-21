"""Marking a morning writing or speaking answer: the points the marker may name, the AI
call, and the strict reading of its mark."""

import math

from services.llm.factory import create_llm_router
from services.llm.json_reply import json_reply_or_none

from ..learner.difficulty import effective_level
from ..models import MapPoint, PracticeAnswer
from ..report.bands import LEVELS

MAX_ALLOWED = 40
MAX_CORRECTIONS = 3
MAX_SCORE = 20
ALLOWED_KINDS = ("grammar", "trap")

SYSTEM_PROMPT = (
    "You are a French teacher marking a learner's short answer to a morning exercise. "
    "You are given the exercise prompt, the target point the learner should use, the "
    "learner's level, the allowed point keys (one per line, `key | label`), and the answer. "
    "Mark the answer on the TCF scale and return ONLY this JSON, with no other text:\n"
    '{"score": <number 0 to 20>, "level": "<A1|A2|B1|B2|C1|C2>", '
    '"corrections": [{"original": "<the learner\'s words>", "corrected": "<the fix>", '
    '"reason": "<one line in English>", "point": "<an allowed key or null>"}], '
    '"target_used": <true|false|null>}\n'
    "Rules: give the 3 most important corrections at most, most important first; each "
    "reason is one line in English; point is one of the allowed keys or null when none "
    "fits; target_used is true when the learner used the target point correctly, false "
    "when they tried it and got it wrong, null when they did not try it."
)
SPEAK_NOTE = (
    "This answer is a transcript of speech: do not mark punctuation, capitals or "
    "spelling that only the transcript could have caused."
)


class NoItem(LookupError):
    """The answer's item is no longer in its session."""


def allowed_points(level: str, target: MapPoint | None) -> list[MapPoint]:
    """The target first, then grammar and trap points at or below the level, at most 40."""
    head = [target] if target is not None else []
    if level not in LEVELS:
        return head
    rest = MapPoint.objects.filter(
        kind__in=ALLOWED_KINDS, cefr_level__in=LEVELS[: LEVELS.index(level) + 1]
    ).order_by("-tcf_weight", "key")
    if target is not None:
        rest = rest.exclude(pk=target.pk)
    return head + list(rest[: MAX_ALLOWED - len(head)])


def _score(raw):
    if isinstance(raw, bool) or not isinstance(raw, int | float):
        return None
    # The range first: isfinite() overflows on a huge int, and NaN fails the range anyway.
    if not 0 <= raw <= MAX_SCORE or not math.isfinite(raw):
        return None
    return raw


def _text(value) -> str:
    return value.strip() if isinstance(value, str) else ""


def _correction(raw, allowed: set[str]) -> dict | None:
    if not isinstance(raw, dict):
        return None
    fields = {name: _text(raw.get(name)) for name in ("original", "corrected", "reason")}
    if not all(fields.values()):
        return None
    point = raw.get("point")
    fields["point"] = point if isinstance(point, str) and point in allowed else None
    return fields


def parse_mark(text: str, allowed: set[str]) -> dict | None:
    """The mark in the reply, every field checked; None when there is no JSON object."""
    data = json_reply_or_none(text)
    if data is None:
        return None
    level = data.get("level")
    raw_corrections = data.get("corrections")
    corrections = [
        fixed
        for fixed in (
            _correction(raw, allowed)
            for raw in (raw_corrections if isinstance(raw_corrections, list) else [])
        )
        if fixed is not None
    ]
    target_used = data.get("target_used")
    return {
        "score": _score(data.get("score")),
        "level": level if isinstance(level, str) and level in LEVELS else None,
        "corrections": corrections[:MAX_CORRECTIONS],
        "target_used": target_used if isinstance(target_used, bool) else None,
    }


def usable(mark: dict | None) -> bool:
    """A mark counts only with a valid score."""
    return mark is not None and mark["score"] is not None


def item_for(answer: PracticeAnswer) -> dict | None:
    """The session item the answer was given to."""
    for item in answer.session.practice or []:
        if isinstance(item, dict) and item.get("id") == answer.item_id:
            return item
    return None


def target_for(item: dict) -> MapPoint | None:
    keys = item.get("points") or []
    return MapPoint.objects.filter(key=keys[0]).first() if keys else None


def _message(answer, item, target, level, allowed) -> str:
    target_line = f"{target.key} | {target.label_fr}" if target is not None else "none"
    lines = [
        f"Prompt: {item.get('prompt', '')}",
        f"Target: {target_line}",
        f"Learner level: {level}",
        "Allowed point keys:",
        *(f"{p.key} | {p.label_fr}" for p in allowed),
    ]
    if answer.kind == "speak":
        lines.append(SPEAK_NOTE)
    lines += ["Answer:", answer.given]
    return "\n".join(lines)


def mark_answer(answer: PracticeAnswer) -> dict:
    """One AI call; the checked mark. Raises NoItem, or another error when there is no
    usable mark (the caller retries)."""
    item = item_for(answer)
    if item is None:
        raise NoItem(answer.item_id)
    target = target_for(item)
    level = item.get("level")
    if level not in LEVELS:
        level = effective_level(answer.user)
    allowed = allowed_points(level, target)
    keys = {p.key for p in allowed}
    router = create_llm_router(
        "writing",
        "live",
        check=lambda text: usable(parse_mark(text, keys)),
        in_request=False,
    )
    reply = router.generate(
        [{"role": "user", "content": _message(answer, item, target, level, allowed)}],
        SYSTEM_PROMPT,
        json=True,
    )
    mark = parse_mark(reply.content, keys)
    if not usable(mark):
        raise ValueError("The reply held no usable mark")
    return mark
