"""The follow-up as the learner sees it: no solution before a practice answer, and no
step argument that would give away the answer to an open question (Ruling 14)."""

from apps.core.serializers import hidden_words
from apps.core.sessions.today import public_item

from .limits import is_stale, remaining_today
from .tools import is_hidden_word


def shown_status(followup, now=None) -> str:
    """A pending or running follow-up that went stale is shown as failed."""
    if followup.status in ("pending", "running") and is_stale(followup, now):
        return "failed"
    return followup.status


def _names_hidden(arg, hidden: set[str]) -> bool:
    """True when the argument, or a point key's part after ":", is a hidden word."""
    if not hidden or not isinstance(arg, str) or not arg:
        return False
    return any(is_hidden_word(hidden, word) for word in (arg, arg.split(":", 1)[-1]) if word)


def shown_steps(followup, session, hidden: set[str]) -> list[dict]:
    """The steps, with an argument blanked while it could give an open answer away.

    On a hint (its question still open) every argument is blanked; on any anchor, an
    argument that names a word an open question asks about is blanked. Once the
    question is answered, the arguments come back.
    """
    steps = followup.steps or []
    if followup.hint and followup.item_id not in (session.answers or {}):
        return [{**step, "arg": ""} for step in steps]
    return [
        {**step, "arg": ""} if _names_hidden(step.get("arg"), hidden) else step for step in steps
    ]


def followup_payload(followup, remaining=None, session=None, hidden=None) -> dict:
    """The follow-up for the page. A list passes its session and hidden words, read once."""
    if session is None:
        session = followup.daily_session or followup.review_session
    if hidden is None:
        hidden = hidden_words(session)
    answers = followup.practice_answers or {}
    return {
        "id": followup.id,
        "item_id": followup.item_id or None,
        "kind": followup.kind,
        "question": followup.question,
        "hint": followup.hint,
        "status": shown_status(followup),
        "steps": shown_steps(followup, session, hidden),
        "answer": followup.answer,
        "blocks": followup.blocks,
        "practice": [public_item(p, answers.get(str(p.get("id")))) for p in followup.practice],
        "remaining": remaining_today(followup.user) if remaining is None else remaining,
    }
