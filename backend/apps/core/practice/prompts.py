"""Prompts for the morning writing and speaking items: a hand-written bank, the rule that
checks a prompt, and the fallback that builds both items without AI."""

import json
import random
import re
from pathlib import Path

# backend/apps/core/practice/prompts.py -> repo root
BANK_PATH = Path(__file__).resolve().parents[4] / "data" / "write_speak_prompts_fr.json"
LEVELS = ("A1", "A2", "B1", "B2", "C1")
MIN_LEN, MAX_LEN = 20, 300
# The title in guillemets (non-breaking spaces inside, as in French print): the frame never
# needs an article or an agreement with the title.
ARTICLE_TOPIC = "l'article «\u00a0{title}\u00a0»"
MAX_TOPIC = 80
_TRAILING = re.compile(r"[\s.!?:;,\u2026]+$")

_bank: dict | None = None


def load_bank() -> dict:
    global _bank
    if _bank is None:
        _bank = json.loads(BANK_PATH.read_text(encoding="utf-8"))
    return _bank


def practice_target(targets):
    """The first grammar or trap target, else the first target, else None."""
    targets = list(targets)
    for t in targets:
        if t.kind in ("grammar", "trap"):
            return t
    return targets[0] if targets else None


def valid_prompt(text: str, target) -> bool:
    """20 to 300 characters, naming the target's French label."""
    if not isinstance(text, str) or not MIN_LEN <= len(text) <= MAX_LEN:
        return False
    return bool(target.label_fr) and target.label_fr.lower() in text.lower()


def practice_item(kind: str, prompt: str, target, level: str) -> dict:
    return {
        "id": "w1" if kind == "write" else "s1",
        "kind": kind,
        "prompt": prompt,
        "skill": "writing" if kind == "write" else "speaking",
        "points": [target.key],
        "level": level,
    }


def templates(kind: str, level: str, has_article: bool) -> list[str]:
    """The bank's templates for the kind and level (C2 uses C1, an unknown level A2): about
    the article, or about the learner's day (`write_day`, `speak_day`) when there is none."""
    level = "C1" if level == "C2" else level
    if level not in LEVELS:
        level = "A2"
    return load_bank()[kind if has_article else f"{kind}_day"][level]


def topic_phrase(article) -> str | None:
    """The article's title as `l'article « title »` (at most 80 characters of it, the closing
    punctuation dropped), or None when there is no article or no title."""
    title = (getattr(article, "title", "") or "").strip()[:MAX_TOPIC] if article else ""
    title = _TRAILING.sub("", title)
    return ARTICLE_TOPIC.format(title=title) if title else None


def render(template: str, topic: str | None, target) -> str:
    return template.format(topic=topic or "", point=target.label_fr)


def fallback_practice(targets, article, level: str) -> list[dict]:
    target = practice_target(targets)
    if target is None:
        return []
    topic = topic_phrase(article)
    return [
        practice_item(
            kind,
            render(random.choice(templates(kind, level, topic is not None)), topic, target),
            target,
            level,
        )
        for kind in ("write", "speak")
    ]
