"""One turn of the tutor, whatever place the learner talks to it from (#84).

A turn has three steps: ``prepare`` (what the model is told: the instructions and the
history), ``send`` (the AI call) and ``store`` (both messages in one transaction, then the
summary and the points). ``run_turn`` does all three. ``send`` reads no row of the turn from
the database, so the Telegram bot runs it on another thread than the other two.

The caller finds the conversation, turns speech and pictures into a ``Turn``, and makes its
own answer from the stored messages. Nothing here logs what the learner or the model wrote.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass, replace
from typing import TYPE_CHECKING

from django.db import transaction
from django.utils import timezone

from apps.agents.coach.sessions import TypedIn, note_help, typed_in
from apps.agents.coach.texts import coach_persona, without_quiz
from apps.core.learner.ranking import missed_points
from services.llm.factory import create_llm_router
from services.memory import assemble_user_context, is_memory_enabled
from services.rag.context import retrieve_context_for_query

from .blocks import drop_card_notes, extract_blocks, mix_quizzes
from .history import ChatHistory, build_history, with_cards
from .level import (
    corrections_section,
    extra_rules,
    level_section,
    points_section,
    takes_choice,
    talks,
    turn_level,
)
from .models import Conversation, Message
from .summary import queue_summary_if_due
from .system_prompt import compose_system_prompt, prompt_language
from .tasks import queue_check
from .titles import message_title

if TYPE_CHECKING:
    from apps.agents.models import Agent
    from apps.users.models import User

logger = logging.getLogger(__name__)


class ReplyFailed(Exception):
    """The AI gave no reply, or an empty one, and nothing was stored. Its text is the error's
    type only."""


class EmptyReply(Exception):
    """The AI answered, but nothing the learner could read or use."""

    def __init__(self):
        super().__init__("The reply holds no text and no card.")


@dataclass(frozen=True)
class Picture:
    data: bytes
    mime_type: str


@dataclass(frozen=True)
class Turn:
    """What the learner said, and what the place they said it in can do."""

    user: User
    # None: asked outside a chat. There is no history then, and nothing to store.
    conversation: Conversation | None
    said: str  # what is stored as the learner's message
    asked: str | None = None  # what the model reads instead ("" for a picture alone)
    mode: str = "conversation"
    agent: Agent | None = None
    mention: str | None = None
    picture: Picture | None = None
    cards: bool = True  # the place can show cards
    # Their notes, their documents and the points they missed may be read. Their level always is.
    knows_learner: bool = True
    # The message is checked for mistakes in the background, and the corrections show under it.
    checked: bool = False
    # The level the learner chose with this message, for the whole chat: "" is back to the
    # automatic one, None is no news.
    level: str | None = None
    # The place lets the learner choose. Elsewhere the level is the automatic one, whatever the
    # chat keeps.
    level_choice: bool = True
    # In a session the grammar coach leads: the learner sees the question that is open. False
    # while the page still shows the verdict on the one before.
    question_shown: bool = True


@dataclass(frozen=True)
class Prepared:
    turn: Turn
    history: ChatHistory
    system_prompt: str
    rag_used: bool
    # Set in a session the grammar coach leads (apps/agents/coach).
    led: TypedIn | None = None


@dataclass(frozen=True)
class Reply:
    prose: str
    blocks: list[dict]
    provider: str
    tokens_used: int


def prepare(turn: Turn) -> Prepared:
    """The instructions and the history of one turn. The notes, the documents or the points
    that cannot be read are left out."""
    led = typed_in(turn.user, turn.conversation, question_shown=turn.question_shown)
    if led is not None:
        # Also where the page did not name the agent, as on the Ask page and by voice.
        turn = replace(turn, agent=led.agent)
    asked = turn.said if turn.asked is None else turn.asked
    history = build_history(turn.conversation or Conversation(), new_message=asked)
    documents = _documents(turn, asked)
    system_prompt = compose_system_prompt(
        turn.user,
        mode=turn.mode,
        agent=turn.agent,
        documents=documents,
        learner_context=_notes(turn),
        summary=history.summary,
        mention=turn.mention,
        cards=turn.cards,
        picture=turn.picture is not None,
        card_lines=history.card_lines,
        persona=coach_persona() if led else "",
        coach=led.state if led else "",
        **_level_parts(turn),
    )
    return Prepared(turn, history, system_prompt, rag_used=bool(documents), led=led)


def _documents(turn: Turn, asked: str) -> str | None:
    """Excerpts of the learner's documents, in a plain conversation only: an agent, a scene
    and a picture have a focused brief of their own."""
    if (
        not turn.knows_learner
        or turn.mode != "conversation"
        or turn.agent is not None
        or turn.picture is not None
    ):
        return None
    try:
        return retrieve_context_for_query(user_id=turn.user.pk, query=asked)
    except Exception as exc:
        # The type only: an embedding error can quote the query it was given.
        logger.warning("Reading the documents for a chat failed: %s", type(exc).__name__)
        return None


def _notes(turn: Turn) -> str:
    """The LEARNER CONTEXT block, when memory is on."""
    if not turn.knows_learner or not is_memory_enabled():
        return ""
    try:
        return assemble_user_context(turn.user)
    except Exception as exc:
        logger.warning("Reading the learner's notes for a chat failed: %s", type(exc).__name__)
        return ""


def _level_parts(turn: Turn) -> dict[str, str]:
    """The level of the turn and, in a talk, what the learner missed lately and who corrects
    (#127). A learner of English has none of them."""
    if prompt_language(turn.user) != "fr":
        return {}
    level = turn_level(turn)
    parts = {"level": level_section(level, extra_rules(turn))}
    if talks(turn):
        points = _points(turn)
        parts["points"] = points
        parts["corrections"] = corrections_section(shown_under=turn.checked, points=bool(points))
    return parts


def _points(turn: Turn) -> str:
    """What the learner missed lately, by name: not where others read the answer."""
    if not turn.knows_learner:
        return ""
    try:
        points = missed_points(turn.user, timezone.now())
    except Exception as exc:
        logger.warning("Reading the missed points for a chat failed: %s", type(exc).__name__)
        return ""
    return points_section([point.label_fr for point in points])


def send(prepared: Prepared) -> Reply:
    """The AI's reply, its cards apart from its text, without card lines it copied from the
    history. Where cards cannot be shown they are dropped, so that the history never names one
    the learner did not see. Raises what the AI pool raises, and EmptyReply when no text and no
    card is left."""
    asked = {"messages": prepared.history.messages, "system_prompt": prepared.system_prompt}
    picture = prepared.turn.picture
    if picture is None:
        response = create_llm_router("chat", "live").generate(**asked)
    else:
        response = create_llm_router("vision", "live").generate_with_image(
            image_data=picture.data, image_mime_type=picture.mime_type, **asked
        )
    prose, blocks = extract_blocks(response.content)
    prose = drop_card_notes(prose)
    if prepared.led is not None:
        prose, blocks = without_quiz(prose, blocks)
    if not prepared.turn.cards:
        blocks = []
    if not blocks and not prose.strip():
        raise EmptyReply
    return Reply(
        prose=prose,
        blocks=mix_quizzes(blocks, prose),
        provider=response.provider,
        tokens_used=response.tokens_used,
    )


def store(
    prepared: Prepared,
    reply: Reply,
    *,
    also: Callable[[Message, Message], None] | None = None,
) -> tuple[Message, Message]:
    """Store the whole turn together: the conversation when it is new, the level chosen for it,
    the learner's message and the reply. The message of a ``checked`` turn is checked for
    mistakes in the background. ``also`` is called with both messages as the last step of the
    transaction; when it raises, nothing is stored. The summary and the points come after, and
    never raise."""
    turn = prepared.turn
    conversation = turn.conversation
    if conversation is None:
        raise ValueError("A turn outside a conversation cannot be stored.")
    with transaction.atomic():
        if turn.level is not None and takes_choice(turn):
            conversation.level = turn.level
            # Written even when it looks the same: another turn may have stored its own since.
            if conversation.pk is not None:
                conversation.save(update_fields=["level"])
        if conversation.pk is None:
            conversation.save()
        if prepared.led is None:  # a led session keeps the name of its point
            _name_agent_session(conversation, turn.said)
        user_message = Message.objects.create(
            conversation=conversation,
            role="user",
            content=turn.said,
            correction_status="pending" if turn.checked else "",
        )
        if turn.checked:
            queue_check(user_message)
        reply_message = Message.objects.create(
            conversation=conversation,
            role="assistant",
            content=reply.prose,
            blocks=reply.blocks,
            provider=reply.provider,
            tokens_used=reply.tokens_used,
        )
        if prepared.led is not None:
            note_help(prepared.led)
        if also is not None:
            also(user_message, reply_message)
    # The reply is sized as the next turn sends it, its cards named.
    queue_summary_if_due(conversation, prepared.history, with_cards(reply.prose, reply.blocks))
    _reward_conversation(turn.user, conversation)
    return user_message, reply_message


def run_turn(
    turn: Turn,
    *,
    also: Callable[[Message, Message], None] | None = None,
) -> tuple[Prepared, Message, Message]:
    """All three steps. Raises ReplyFailed when the AI gives no reply; an error of ``store``
    is raised as it is."""
    prepared = prepare(turn)
    try:
        reply = send(prepared)
    except Exception as exc:
        logger.error("The AI's reply in a chat failed: %s", type(exc).__name__)
        raise ReplyFailed(type(exc).__name__) from None
    return prepared, *store(prepared, reply, also=also)


def _name_agent_session(conversation: Conversation, said: str) -> None:
    """An agent's session takes its first message as its title, as a chat does."""
    if not conversation.is_agent_session or conversation.messages.exists():
        return
    conversation.title = message_title(said)
    conversation.save(update_fields=["title"])


def _reward_conversation(user, conversation) -> None:
    """XP once, at the learner's 5th message of a conversation. Never raises: the turn is
    stored by now, and nothing after that may fail its reply (#84)."""
    from apps.gamification.constants import XPActivity
    from apps.gamification.services import Award, record_activity

    try:
        if Message.objects.filter(conversation=conversation, role="user").count() != 5:
            return
        record_activity(user, Award(XPActivity.AI_CONVERSATION, f"conversation_{conversation.id}"))
    except Exception as exc:
        logger.warning("Conversation XP failed: %s", type(exc).__name__)
