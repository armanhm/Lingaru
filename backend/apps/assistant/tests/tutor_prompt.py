"""What the prompt of a learner of French holds after its base (#127), for the tests that
compare a whole prompt. A learner of English has the base alone."""

from apps.assistant.level import GIVE_TRANSLATION, KEEP_TASK, corrections_section, level_section


def with_tutor_parts(
    base: str,
    language: str = "fr",
    *,
    level: str = "B1",
    also: str | None = None,
    shown_under: bool | None = None,
) -> str:
    """``shown_under``: None where the turn is a tool and no talk: corrections are not named, and
    the level keeps what the task asks for, and ``also`` (a KEEP_ text of ``level.py``). The learner has
    missed no points."""
    if language != "fr":
        return base
    if shown_under is None:
        extra = (KEEP_TASK, also) if also else (KEEP_TASK,)
        return f"{base}\n\n{level_section(level, extra)}"
    corrections = corrections_section(shown_under=shown_under, points=False)
    return f"{base}\n\n{level_section(level, (GIVE_TRANSLATION,))}\n\n{corrections}"
