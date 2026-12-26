"""The level the French tutor speaks at, and what goes with it in its instructions (#127).

Three parts of the system prompt come from here, for learners of French only:

- the level: on every turn, with the rule of that level. It goes before a level that an agent's
  stored persona may name. Where the task is the learner's own text (correcting, translating)
  only the explanations follow it.
- the points: what the learner missed lately, by name.
- the corrections: whether the app shows them under the message, so that the reply does not
  repeat them, or nothing does.

The last two are for a talk (a free conversation or a role play). The engine finds the level and
the points and puts the parts together (``engine.py``); the texts are fixed.
"""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from apps.core.learner.difficulty import effective_level

if TYPE_CHECKING:
    from apps.users.models import User

    from .engine import Turn
    from .models import Conversation

logger = logging.getLogger(__name__)

# When the learner's level cannot be read.
DEFAULT_LEVEL = "B1"

_NATURAL = (
    "Write natural French, with nuance and the right register. Explain a word only when the "
    "learner asks."
)
LEVEL_RULES = {
    "A1": (
        "Write very short French sentences in the present tense, with everyday words. Put the "
        "English of a hard word in brackets after it. Explain a rule in English."
    ),
    "A2": (
        "Write short French sentences. Use the present, the passé composé and the near future. "
        "Now and then put the English of a hard word in brackets. Explain a rule in simple "
        "French first, then in English."
    ),
    "B1": (
        "Write French with the usual tenses and common linking words. Explain a hard word in "
        "simple French, not in English."
    ),
    "B2": (
        "Write French with all the usual tenses, the subjunctive and some idioms. Explain only "
        "rare words."
    ),
    "C1": _NATURAL,
    "C2": _NATURAL,
}

# The tools and the agents whose task is the learner's own text.
OWN_TEXT_MODE = "grammar_correction"
OWN_TEXT_MENTIONS = ("correct", "translate")
OWN_TEXT_AGENTS = ("translation-lab",)


# --- the level of a turn -----------------------------------------------------------


def automatic_level(user: User) -> str:
    """The level of the learner's daily session, or DEFAULT_LEVEL when it cannot be read."""
    try:
        return effective_level(user)
    except Exception as exc:
        logger.warning("Reading the learner's level for a chat failed: %s", type(exc).__name__)
        return DEFAULT_LEVEL


def turn_level(user: User, conversation: Conversation | None) -> str:
    """The level the tutor speaks at in this conversation: the automatic one."""
    return automatic_level(user)


# --- what kind of turn it is ---------------------------------------------------------


def talks(turn: Turn) -> bool:
    """Whether the turn is a free conversation or a role play. A tool, an agent and a picture
    to read in a plain conversation are not."""
    if turn.agent is not None or turn.mention:
        return False
    if turn.mode == "conversation":
        return turn.picture is None
    return turn.mode.startswith("roleplay_")


def own_text(turn: Turn) -> bool:
    """Whether the task is the learner's own text. A mention counts before the agent, and the
    agent before the mode, as in the instructions."""
    if turn.mention:
        return turn.mention in OWN_TEXT_MENTIONS
    if turn.agent is not None:
        return turn.agent.mode == OWN_TEXT_MODE or turn.agent.slug in OWN_TEXT_AGENTS
    return turn.mode == OWN_TEXT_MODE


# --- the texts -------------------------------------------------------------------


def level_section(level: str, *, own_text: bool) -> str:
    text = (
        f"The learner's level is {level}. This goes before any other level named in these "
        f"instructions. {LEVEL_RULES[level]}"
    )
    if own_text:
        text += (
            " The text the learner gives you keeps its own level: only your explanations "
            "follow this one."
        )
    return text


def points_section(labels: list[str]) -> str:
    if not labels:
        return ""
    return (
        f"Points the learner missed lately: {'; '.join(labels)}. Use them when the subject "
        "allows. Do not say that you do, and do not turn the chat into a quiz."
    )


def corrections_section(*, shown_under: bool) -> str:
    """``shown_under``: the app checks this message and shows its corrections under it."""
    if shown_under:
        return (
            "The app checks the learner's message and shows the corrections under it. Do not "
            "repeat them: answer what the learner said. Explain a mistake, in one sentence, "
            "only when it hides the meaning or is one of the points above. When the learner "
            "asks to be corrected, correct everything."
        )
    return (
        "Nothing else corrects this message. You may name one mistake, the one that matters "
        "most, in one sentence. When the learner asks to be corrected, correct everything."
    )
