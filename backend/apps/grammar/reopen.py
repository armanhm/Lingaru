"""A drill session as it is shown again, from the questions it keeps."""

from .models import GrammarDrillItem, GrammarSession
from .serializers import SessionTopicSerializer


def topic_body(session: GrammarSession) -> dict | None:
    """The session's topic; None for a diagnostic, which has none."""
    return SessionTopicSerializer(session.topic).data if session.topic else None


def standing(session: GrammarSession) -> tuple[int, int]:
    """(right answers, questions) of a session that keeps its questions, counting only
    those that still exist."""
    left = GrammarDrillItem.objects.filter(id__in=[row["id"] for row in session.items])
    return session.answers.filter(drill_item__in=left, is_correct=True).count(), left.count()


def _in_kept_order(options: list, kept: list) -> list:
    """The options as they are now, in the order the session showed them.

    One added since comes last, one removed since is gone.
    """
    return [o for o in kept if o in options] + [o for o in options if o not in kept]


def open_body(session: GrammarSession) -> dict | None:
    """The questions of an open session, with the results so far; None when there are none.

    A question still open carries neither its answer nor its explanation. One removed since
    the start is left out, and one changed is shown as it is now. `position` is the first
    question without an answer, None when all have one. `score` counts the questions shown.
    """
    kept = session.items or []
    drills = GrammarDrillItem.objects.in_bulk([row["id"] for row in kept])
    if not drills:
        return None
    answers = {a.drill_item_id: a for a in session.answers.all()}
    items = []
    for row in kept:
        drill = drills.get(row["id"])
        if drill is None:
            continue
        given = answers.get(drill.id)
        items.append(
            {
                "id": drill.id,
                "type": drill.type,
                "prompt": drill.prompt,
                "options": _in_kept_order(drill.options or [], row["options"]),
                "difficulty": drill.difficulty,
                "answer": given
                and {
                    "user_answer": given.user_answer,
                    "correct": given.is_correct,
                    "correct_answer": drill.correct_answer,
                    "explanation": drill.explanation,
                },
            }
        )
    position = next((i for i, item in enumerate(items) if item["answer"] is None), None)
    score = sum(1 for item in items if item["answer"] and item["answer"]["correct"])
    return {"position": position, "score": score, "items": items}
