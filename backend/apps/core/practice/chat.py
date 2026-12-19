"""Checking one chat message the learner typed: which messages are worth it, the AI call with
its own JSON-only prompt, and the strict reading of its corrections."""

import uuid

from services.llm.factory import create_llm_router
from services.llm.json_reply import json_reply_or_none

from ..learner.difficulty import effective_level
from .marking import MAX_CORRECTIONS, _correction, allowed_points

MIN_WORDS = 3
MAX_CHARS = 1500

CHAT_PROMPT_FR = (
    "You check one chat message written by a learner of French. You are given the learner's "
    "level, the allowed point keys (one per line, `key | label`) and the message. "
    "Return ONLY this JSON, with no other text:\n"
    '{"corrections": [{"original": "<the learner\'s exact words>", "corrected": "<the fix>", '
    '"reason": "<one line>", "point": "<an allowed key or null>"}]}\n'
    "Rules: correct only real mistakes in French (grammar, agreement, conjugation, spelling, "
    "a word that is wrong); never style, register, punctuation or capitals; never rewrite what "
    "is correct. Copy original exactly from the message. Give the 3 most important corrections "
    "at most, most important first. point is one of the allowed keys or null when none fits. "
    'When the message is not written in French, or has no mistake, return {"corrections": []}.'
)
CHAT_PROMPT_EN = (
    "You check one chat message written by a learner of English. You are given the learner's "
    "level and the message. Return ONLY this JSON, with no other text:\n"
    '{"corrections": [{"original": "<the learner\'s exact words>", "corrected": "<the fix>", '
    '"reason": "<one line>"}]}\n'
    "Rules: correct only real mistakes in English (grammar, agreement, verb forms, spelling, "
    "a word that is wrong); never style, register, punctuation or capitals; never rewrite what "
    "is correct. Copy original exactly from the message. Give the 3 most important corrections "
    "at most, most important first. "
    'When the message is not written in English, or has no mistake, return {"corrections": []}.'
)
REASON_LANGUAGE = {
    "fr": "Write each reason in French, speaking to the learner as tu.",
    "en": "Write each reason in English.",
}


def new_correction_id() -> str:
    return uuid.uuid4().hex[:8]


def worth_checking(text: str) -> bool:
    """A message of a bounded length with at least three words that hold a letter."""
    stripped = text.strip()
    if len(stripped) > MAX_CHARS:
        return False
    words = [word for word in stripped.split() if any(ch.isalpha() for ch in word)]
    return len(words) >= MIN_WORDS


def parse_chat_mark(reply: str, allowed: set[str], message: str) -> list[dict] | None:
    """The corrections in the reply that fix words the learner wrote; None when the reply holds
    no corrections list."""
    data = json_reply_or_none(reply)
    if data is None or not isinstance(data.get("corrections"), list):
        return None
    # Filtered before the cap, so a dropped correction leaves room for the next valid one.
    written = message.casefold()
    kept = [
        fix
        for fix in (_correction(raw, allowed) for raw in data["corrections"])
        if fix is not None
        and fix["original"].casefold() in written
        and fix["original"].casefold() != fix["corrected"].casefold()
    ]
    return kept[:MAX_CORRECTIONS]


def _system_prompt(user) -> str:
    prompt = CHAT_PROMPT_EN if user.target_language == "en" else CHAT_PROMPT_FR
    return f"{prompt}\n{REASON_LANGUAGE['fr' if user.ui_language == 'fr' else 'en']}"


def mark_chat_message(user, text: str) -> list[dict]:
    """One background AI call; the checked corrections. Raises when there is no usable reply
    (the caller retries)."""
    level = effective_level(user)
    lines = [f"Learner level: {level}"]
    keys: set[str] = set()
    if user.target_language != "en":
        allowed = allowed_points(level, None)
        keys = {p.key for p in allowed}
        lines += ["Allowed point keys:", *(f"{p.key} | {p.label_fr}" for p in allowed)]
    lines += ["Message:", text]
    router = create_llm_router(
        "writing",
        "background",
        check=lambda reply: parse_chat_mark(reply, keys, text) is not None,
        in_request=False,
    )
    reply = router.generate(
        [{"role": "user", "content": "\n".join(lines)}], _system_prompt(user), json=True
    )
    corrections = parse_chat_mark(reply.content, keys, text)
    if corrections is None:
        raise ValueError("The reply held no usable check")
    return corrections
