"""The conversation history one chat turn sends to the model (#79).

The chat engine (``engine.py``) builds it here for every turn, on the web and on
Telegram; the summary's refresh reads the same window. The model gets the newest
messages that fit ``CHAT_HISTORY_MAX_TOKENS`` (approximate tokens, characters / 4),
oldest first, and the conversation's rolling summary when it has one; the summary
counts toward the budget. A tutor's reply is sent with one line for each card or
quiz it had (``blocks.cards_note``), which counts too, so the model knows what it
gave; ``blocks.drop_card_notes`` takes such lines out of a reply that copies them.
``card_lines`` says that the history holds one, so that the prompt explains them.
A stored message with nothing to send (no text, no card) is left out.
Messages the summary covers are never sent again. The newest learner message is
always sent, even when it alone is over the budget.

The engine puts ``summary`` in the system prompt (``compose_system_prompt``'s
``summary``), so the model reads it as the earlier part of the conversation.
Only the newest rows are read, a page at a time (one query unless the window
holds more than ``PAGE_ROWS`` messages), so a turn costs the same in a long
conversation as in a short one.
This module only reads; it never logs message text.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from django.conf import settings

from apps.grammar.models import GrammarSession

from .blocks import GRAMMAR_ROUND, cards_note, has_card_note
from .models import Message

CHARS_PER_TOKEN = 4
# Rows read per query, newest first, until the budget is spent: 200 rows cover
# the default budget for messages of 120 characters or more, so a turn almost
# always reads its window in one query.
PAGE_ROWS = 200


def approx_tokens(text: str | None) -> int:
    """About how many tokens ``text`` is: its length / 4, rounded up."""
    return -(-len(text or "") // CHARS_PER_TOKEN)


def sent_rows(rows) -> list[tuple[int, str, str]]:
    """(pk, role, text as the model is sent it) for each message of the ``rows`` queryset,
    in its order, in one query; one more when a reply holds a round of the grammar coach."""
    read = list(rows.values_list("pk", "role", "content", "blocks"))
    results = _round_results(read)
    return [
        (pk, role, with_cards(content, blocks, results) if role == "assistant" else content)
        for pk, role, content, blocks in read
    ]


def _round_results(read) -> dict[int, dict]:
    """{session id: its score and total} of the finished rounds among the cards."""
    ids = {
        block.get("session_id")
        for _, role, _, blocks in read
        if role == "assistant" and isinstance(blocks, list)
        for block in blocks
        if isinstance(block, dict) and block.get("type") == GRAMMAR_ROUND
    }
    if not ids:
        return {}
    done = GrammarSession.objects.filter(pk__in=ids, completed_at__isnull=False)
    return {row.pop("pk"): row for row in done.values("pk", "score", "total")}


def with_cards(content: str, blocks, results: dict[int, dict] | None = None) -> str:
    """A tutor's reply as the model is sent it: its text, then a line for each card.
    ``results``: how the rounds of the grammar coach among them ended."""
    if results:
        blocks = [
            {**block, **results.get(block.get("session_id"), {})}
            if block.get("type") == GRAMMAR_ROUND
            else block
            for block in blocks
            if isinstance(block, dict)
        ]
    return "\n".join(part for part in (content, cards_note(blocks)) if part)


@dataclass(frozen=True)
class ChatHistory:
    """What one turn sends: ``messages`` ({role, content}, oldest first) and the
    rolling ``summary`` ('' when none). ``first_id`` is the oldest message sent (None
    when that is the new message, not stored yet);
    ``truncated`` says older messages exist that are neither sent nor covered
    by the summary (the part a summary refresh would cover); ``tokens`` is the
    approximate size of ``messages``; ``card_lines`` says a reply in it names a card."""

    messages: list[dict] = field(default_factory=list)
    summary: str = ""
    first_id: int | None = None
    truncated: bool = False
    tokens: int = 0
    card_lines: bool = False


def build_history(
    conversation, *, new_message: str | None = None, max_tokens: int | None = None
) -> ChatHistory:
    """The history for the next model call in ``conversation`` (see the module).
    ``new_message`` is the learner's message this turn answers when it is not stored yet (it
    is stored with its reply, #84); ``conversation`` may be a new, unsaved one."""
    budget = settings.CHAT_HISTORY_MAX_TOKENS if max_tokens is None else max_tokens
    summary = (conversation.summary or "").strip()
    through = conversation.summary_through if summary else None
    budget -= approx_tokens(summary)

    rows = (
        Message.objects.none()
        if conversation.pk is None
        else Message.objects.filter(conversation=conversation)
    )
    if through is not None:
        rows = rows.filter(pk__gt=through)
    rows = rows.order_by("-pk")

    picked: list[tuple[int | None, str, str]] = []  # newest first
    used = 0
    kept_learner = False
    if new_message is not None:
        picked.append((None, "user", new_message))
        used = approx_tokens(new_message)
        kept_learner = True
    truncated = False
    before = None
    while not truncated:
        page = sent_rows((rows.filter(pk__lt=before) if before else rows)[:PAGE_ROWS])
        for pk, role, content in page:
            if not content.strip():
                continue
            cost = approx_tokens(content)
            if kept_learner and used + cost > budget:
                truncated = True
                break
            picked.append((pk, role, content))
            used += cost
            kept_learner = kept_learner or role == "user"
        if len(page) < PAGE_ROWS:
            break
        before = page[-1][0]

    picked.reverse()
    if truncated:
        # A cut window starts on a learner message: a reply without its
        # question reads oddly, and some providers want a user turn first.
        while len(picked) > 1 and picked[0][1] != "user":
            picked.pop(0)
    return ChatHistory(
        messages=[{"role": role, "content": content} for _, role, content in picked],
        summary=summary,
        first_id=picked[0][0] if picked else None,
        truncated=truncated,
        tokens=sum(approx_tokens(content) for _, _, content in picked),
        card_lines=any(role == "assistant" and has_card_note(text) for _, role, text in picked),
    )
