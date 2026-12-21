"""What a checked chat message leaves in practice: a journal entry per correction, a wrong
attempt on its point for a learner of French, and the undo when the learner says it was not a
mistake."""

from apps.progress.models import MistakeEntry
from apps.progress.services import record_mistake

from ..attempts import record_attempt
from ..learner.state import rebuild_learner_state
from ..models import Attempt, MapPoint
from .chat import new_correction_id

CHAT_SOURCE = "core_chat"
CHAT_SKILL = "structures"

# Checked in this order; the first key fragment found names the journal's mistake type.
_MISTAKE_TYPES = (
    (
        (
            "conjug",
            "passe-compose",
            "imparfait",
            "futur",
            "subjunctive",
            "subjonctif",
            "conditionnel",
            "imperatif",
        ),
        "conjugation",
    ),
    (("gender", "genre"), "gender"),
    (("prepos",), "preposition"),
)


def chat_ref(message_id: int, correction_id: str) -> str:
    return f"chat:{message_id}:{correction_id}"


def mistake_type_for(point_key: str | None) -> str:
    """The journal's type where the point makes it obvious, otherwise "other"."""
    if point_key:
        for fragments, kind in _MISTAKE_TYPES:
            if any(fragment in point_key for fragment in fragments):
                return kind
    return "other"


def record_chat_corrections(user, message_id: int, marks: list[dict]) -> list[dict]:
    """Record each mark and return the items to store on the message. Raises on a database
    error, so the caller's transaction rolls the whole check back."""
    keys = [mark.get("point") for mark in marks if mark.get("point")]
    points = {point.key: point for point in MapPoint.objects.filter(key__in=keys)}
    stored = []
    for mark in marks:
        correction_id = new_correction_id()
        original, corrected = mark["original"], mark["corrected"]
        entry = record_mistake(
            user, None, original, corrected, mistake_type_for(mark.get("point")), source="chat"
        )
        point = points.get(mark.get("point"))
        if point is not None:
            # Writes nothing for a learner of English.
            record_attempt(
                user,
                source=CHAT_SOURCE,
                source_ref=chat_ref(message_id, correction_id),
                skill=CHAT_SKILL,
                is_correct=False,
                user_answer=original,
                expected_answer=corrected,
                points=[point],
                spot=False,
            )
        stored.append(
            {
                "id": correction_id,
                "original": original,
                "corrected": corrected,
                "reason": mark["reason"],
                "point": mark.get("point"),
                "mistake_id": entry.pk,
            }
        )
    return stored


def undo_chat_correction(user, message_id: int, correction: dict) -> None:
    """Delete what one correction recorded for this learner; the point states are rebuilt when
    an attempt went."""
    _, deleted = Attempt.objects.filter(
        user=user, source=CHAT_SOURCE, source_ref=chat_ref(message_id, correction["id"])
    ).delete()
    if correction.get("mistake_id") is not None:
        MistakeEntry.objects.filter(user=user, pk=correction["mistake_id"]).delete()
    # The queryset's total also counts the points' through rows: read the attempts' own count.
    if deleted.get(Attempt._meta.label, 0) > 0:
        rebuild_learner_state(user)
