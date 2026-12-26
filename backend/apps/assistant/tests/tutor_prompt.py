"""What the prompt of a learner of French holds after its base (#127), for the tests that
compare a whole prompt. A learner of English has the base alone."""

from apps.assistant.level import corrections_section, level_section


def with_tutor_parts(
    base: str,
    language: str = "fr",
    *,
    level: str = "B1",
    own_text: bool = False,
    shown_under: bool | None = None,
) -> str:
    """``shown_under``: None where the turn is no talk, so that corrections are not named."""
    if language != "fr":
        return base
    parts = [base, level_section(level, own_text=own_text)]
    if shown_under is not None:
        parts.append(corrections_section(shown_under=shown_under))
    return "\n\n".join(parts)
