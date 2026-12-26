"""The level the French tutor speaks at, and what goes with it in its instructions (#127).

Three parts of the system prompt come from here, for learners of French only:

- the level: on every turn, with the rule of that level. It goes before a level that an agent's
  stored persona may name. After it stands what the level must not change (``extra_rules``): a
  translation or a tense that is asked for, the learner's own text, an exam's questions.
- the points: what the learner missed lately, by name.
- the corrections: whether the app shows them under the message, so that the reply does not
  repeat them, or nothing does.

The level is the one the learner chose for the chat, else the automatic one of their daily
session. The last two parts are for a talk (a free conversation or a role play). The engine
finds the level and the points and puts the parts together (``engine.py``); the texts are fixed.
"""

from __future__ import annotations

import logging
import re
from typing import TYPE_CHECKING

from apps.core.learner.difficulty import effective_level

from .system_prompt import prompt_language

if TYPE_CHECKING:
    from apps.users.models import User

    from .engine import Turn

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

# The levels whose rule asks for the English of a hard word in brackets, and that English with
# the space before it: "fatigué(e)" and a link have none.
GLOSSED_LEVELS = ("A1", "A2")
_GLOSS = re.compile(r"[ \u00a0]\([^()\n]*\)")

# What the level does not change, said after its own rule. In a talk: a learner may ask what a
# word means, and a word card without its English is not shown.
GIVE_TRANSLATION = "Give a translation when the learner asks for one or a card has a field for it."
# In a tool: a rule about the subjunctive, or a table of tenses, holds them at A1 too.
KEEP_TASK = "Keep every translation and every tense the task asks for."
KEEP_OWN_TEXT = (
    "The text the learner gives you keeps its own level: only your explanations follow this one."
)
KEEP_EXAM_LEVEL = (
    "Exam questions, marks and the text the learner gives you keep their own level: only your "
    "explanations follow this one."
)
# Which tools have one of the last two.
MENTION_RULES = {
    "correct": KEEP_OWN_TEXT,
    "translate": KEEP_OWN_TEXT,
    "exam": KEEP_EXAM_LEVEL,
}
AGENT_RULES = {"translation-lab": KEEP_OWN_TEXT, "exam-coach": KEEP_EXAM_LEVEL}
MODE_RULES = {"grammar_correction": KEEP_OWN_TEXT}


# --- the level of a turn -----------------------------------------------------------


def automatic_level(user: User) -> str:
    """The level of the learner's daily session, or DEFAULT_LEVEL when it cannot be read."""
    try:
        return effective_level(user)
    except Exception as exc:
        logger.warning("Reading the learner's level for a chat failed: %s", type(exc).__name__)
        return DEFAULT_LEVEL


def takes_choice(turn: Turn) -> bool:
    """Whether a choice counts in this turn: the one sent with it, and the one its chat keeps.
    An agent and Telegram have no control for it, and learners of English have no level."""
    if not turn.level_choice or turn.agent is not None:
        return False
    if turn.conversation is not None and turn.conversation.is_agent_session:
        return False
    return prompt_language(turn.user) == "fr"


def turn_level(turn: Turn) -> str:
    """The level the tutor speaks at: the choice sent with this turn, else the one its chat
    keeps, else the automatic one."""
    choice = ""
    if takes_choice(turn):
        if turn.level is not None:
            choice = turn.level
        elif turn.conversation is not None:
            choice = turn.conversation.level
    return choice or automatic_level(turn.user)


def without_glosses(text: str, level: str) -> str:
    """``text`` as the French voice reads it: without the English words in brackets that the
    tutor adds at the first levels. They stay in the text on the screen."""
    if level not in GLOSSED_LEVELS:
        return text
    return _GLOSS.sub("", text).strip() or text


def read_aloud(user: User, text: str, chosen: str = "") -> str:
    """The reply as it is spoken to this learner. ``chosen``: the choice of the chat."""
    if prompt_language(user) != "fr":
        return text
    return without_glosses(text, chosen or automatic_level(user))


# --- what kind of turn it is ---------------------------------------------------------


def talks(turn: Turn) -> bool:
    """Whether the turn is a free conversation or a role play. A tool, an agent and a picture
    to read in a plain conversation are not."""
    if turn.agent is not None or turn.mention:
        return False
    if turn.mode == "conversation":
        return turn.picture is None
    return turn.mode.startswith("roleplay_")


def extra_rules(turn: Turn) -> tuple[str, ...]:
    """The sentences the level part of this turn ends with. A mention counts
    before the agent, and the agent before the mode, as in the instructions."""
    if talks(turn):
        return (GIVE_TRANSLATION,)
    if turn.mention:
        rule = MENTION_RULES.get(turn.mention)
    elif turn.agent is not None:
        rule = AGENT_RULES.get(turn.agent.slug) or MODE_RULES.get(turn.agent.mode)
    else:
        rule = MODE_RULES.get(turn.mode)
    return (KEEP_TASK, rule) if rule else (KEEP_TASK,)


# --- the texts -------------------------------------------------------------------


def level_section(level: str, extra: tuple[str, ...] = ()) -> str:
    """``extra``: the sentences of ``extra_rules``."""
    first = (
        f"The learner's level is {level}. This goes before any other level named in these "
        "instructions."
    )
    return " ".join((first, LEVEL_RULES[level], *extra))


def points_section(labels: list[str]) -> str:
    if not labels:
        return ""
    return (
        f"Points the learner missed lately: {'; '.join(labels)}. Use them when the subject "
        "allows. Do not say that you do, and do not turn the chat into a quiz."
    )


def corrections_section(*, shown_under: bool, points: bool) -> str:
    """``shown_under``: the app checks this message and shows its corrections under it.
    ``points``: the points the learner missed are named above."""
    if shown_under:
        or_a_point = " or is one of the points above" if points else ""
        return (
            "The app checks the learner's message and shows the corrections under it. Do not "
            "repeat them: answer what the learner said. Explain a mistake, in one sentence, "
            f"only when it hides the meaning{or_a_point}. When the learner asks to be "
            "corrected, correct everything."
        )
    return (
        "Nothing else corrects this message. You may name one mistake, the one that matters "
        "most, in one sentence. When the learner asks to be corrected, correct everything."
    )
