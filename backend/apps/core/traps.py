import json
import re
from pathlib import Path

from django.conf import settings

KINDS = {"false_friend", "structure", "confusable"}
LEVELS = {"A1", "A2", "B1", "B2"}
KEY_RE = re.compile(r"^[a-z0-9_-]{2,60}$")
EM_DASH = "\u2014"
TEXT_MAX = 300


def default_traps_path() -> Path:
    return Path(settings.BASE_DIR).parent / "data" / "traps_fr.json"


def _strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for v in value.values():
            yield from _strings(v)
    elif isinstance(value, list):
        for v in value:
            yield from _strings(v)


def _text(value) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _texts(value) -> bool:
    return isinstance(value, list) and all(_text(v) for v in value)


def _check_question(q) -> str | None:
    if not isinstance(q, dict) or q.get("kind") not in ("mcq", "short"):
        return "a question must be an mcq or a short"
    if not _text(q.get("prompt")) or not _text(q.get("correct")) or not _text(q.get("explanation")):
        return "a question needs prompt, correct and explanation"
    if q["kind"] == "mcq":
        options = q.get("options")
        if (
            not _texts(options)
            or not 2 <= len(options) <= 4
            or len(set(options)) != len(options)
            or q["correct"] not in options
        ):
            return (
                "an mcq needs 2 to 4 distinct non-empty string options containing the correct one"
            )
    else:
        accept = q.get("accept")
        if not _texts(accept) or q["correct"] not in accept:
            return "a short question needs accept (non-empty strings) containing the correct answer"
    return None


def _check_entry(e, seen: set) -> str | None:
    if not isinstance(e, dict):
        return "entry must be an object"
    key = e.get("key")
    if not isinstance(key, str) or not KEY_RE.match(key):
        return "invalid key"
    if key in seen:
        return "duplicate key"
    if not isinstance(e.get("kind"), str) or e["kind"] not in KINDS:
        return "invalid kind"
    if not isinstance(e.get("level"), str) or e["level"] not in LEVELS:
        return "invalid level"
    for field in ("title", "label_fr", "explanation"):
        if not _text(e.get(field)):
            return f"{field} is required"
    for field in ("title", "label_fr"):
        if len(e[field]) > TEXT_MAX:
            return f"{field} is longer than {TEXT_MAX} characters"
    pairs = e.get("pairs")
    if not isinstance(pairs, list) or (not pairs and e["kind"] != "structure"):
        return "pairs needs at least one pair (a structure trap may have none)"
    for p in pairs:
        if (
            not isinstance(p, dict)
            or not _text(p.get("wrong"))
            or not _text(p.get("right"))
            or p["wrong"] == p["right"]
            or p.get("lang") not in ("fr", "en")
        ):
            return "invalid pair"
    questions = e.get("questions")
    if not isinstance(questions, list) or not 1 <= len(questions) <= 2:
        return "needs 1 or 2 questions"
    for q in questions:
        problem = _check_question(q)
        if problem:
            return problem
    if any(EM_DASH in s for s in _strings(e)):
        return "contains an em dash"
    return None


def load_traps(path: Path | None = None) -> list[dict]:
    """Read and validate the trap file. A missing file gives no traps."""
    path = Path(path) if path else default_traps_path()
    if not path.exists():
        return []
    data = json.loads(path.read_text(encoding="utf-8"))
    entries = data.get("traps", []) if isinstance(data, dict) else None
    if not isinstance(entries, list):
        raise ValueError(f"{path}: expected an object with a traps list")
    seen: set = set()
    for i, e in enumerate(entries):
        problem = _check_entry(e, seen)
        if problem:
            name = e.get("key") if isinstance(e, dict) and e.get("key") else f"#{i}"
            raise ValueError(f"trap {name}: {problem}")
        seen.add(e["key"])
    return entries


def trap_item(trap, index: int = 0) -> dict:
    """One session item from the trap's approved question."""
    q = trap.questions[index]
    item = {"kind": q["kind"], "prompt": q["prompt"]}
    if q["kind"] == "mcq":
        item["options"] = list(q["options"])
        item["lang"] = "fr"  # every approved trap mcq offers French choices
    item["correct"] = q["correct"]
    if q["kind"] == "short":
        item["accept"] = list(q["accept"])
    item.update(
        {
            "explanation": q["explanation"],
            "points": [trap.point.key],
            "skill": "structures",
            "trap_title": trap.title,
        }
    )
    return item
