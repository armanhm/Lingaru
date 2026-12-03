"""The follow-up as the learner sees it: no solution before a practice answer."""

from apps.core.sessions.today import public_item

from .limits import is_stale, remaining_today


def shown_status(followup, now=None) -> str:
    """A pending or running follow-up that went stale is shown as failed."""
    if followup.status in ("pending", "running") and is_stale(followup, now):
        return "failed"
    return followup.status


def followup_payload(followup, remaining: int | None = None) -> dict:
    answers = followup.practice_answers or {}
    return {
        "id": followup.id,
        "item_id": followup.item_id or None,
        "kind": followup.kind,
        "question": followup.question,
        "hint": followup.hint,
        "status": shown_status(followup),
        "steps": followup.steps,
        "answer": followup.answer,
        "blocks": followup.blocks,
        "practice": [public_item(p, answers.get(str(p.get("id")))) for p in followup.practice],
        "remaining": remaining_today(followup.user) if remaining is None else remaining,
    }
