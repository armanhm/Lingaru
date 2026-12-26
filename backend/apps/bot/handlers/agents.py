"""`/agents` Telegram command, list the active assistant agents and let
the user run one with a single follow-up message.

Conversation flow:
  1. /agents              → shows list with inline-keyboard "Run" buttons.
  2. user taps a button   → bot asks for input: "Send me text to run
                            <agent> on."
  3. user replies with text → the chat engine answers with the agent's
                            persona, in the language the user learns.
                            Nothing is stored.
  4. user can /cancel at any step.

This is intentionally lightweight, for full multi-turn chat the user
should keep using /chat. /agents is for one-shot specialist queries
("correct this sentence", "explain this grammar").
"""

import asyncio
import logging

from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update
from telegram.ext import (
    CallbackQueryHandler,
    CommandHandler,
    ContextTypes,
    ConversationHandler,
    MessageHandler,
    filters,
)

from apps.agents.models import Agent
from apps.assistant.engine import EmptyReply, Turn, prepare, send
from apps.bot.handlers.common import HTML, esc, reply_long
from apps.bot.handlers.start import get_or_create_telegram_user
from apps.bot.threads import db_sync_to_async, db_worker
from apps.users.models import User

logger = logging.getLogger(__name__)

ASK_INPUT = 1


def _list_active_agents() -> list[Agent]:
    return list(Agent.objects.filter(is_active=True).order_by("order", "name"))


def _get_agent_by_slug(slug: str) -> Agent | None:
    return Agent.objects.filter(slug=slug, is_active=True).first()


@db_worker
def _run_agent_sync(agent: Agent, user_text: str, *, user: User) -> str:
    """The agent's reply to one message (or a friendly error), run with
    `asyncio.to_thread`. The message is asked outside a chat, so the engine
    reads the learner's level for it and no other row, neither notes nor
    documents go along, and nothing is stored. Telegram can't show cards, so none are asked for.
    """
    turn = Turn(
        user=user,
        conversation=None,
        said=user_text,
        agent=agent,
        cards=False,
        knows_learner=False,
    )
    try:
        return send(prepare(turn)).prose.strip()
    except EmptyReply:
        return "(empty response)"
    except Exception as exc:
        logger.warning("Agent %s LLM call failed: %s", agent.slug, type(exc).__name__)
        return f"Agent failed: {exc.__class__.__name__}. Try again later."


async def agents_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    """List all active agents with inline-keyboard run buttons."""
    agents = await db_sync_to_async(_list_active_agents)()

    if not agents:
        await update.message.reply_text(
            "No agents configured yet. Run `python manage.py seed_agents` "
            "on the server to populate the gallery."
        )
        return

    lines = ["<b>Specialist agents</b>", ""]
    keyboard_rows = []
    row = []
    for agent in agents:
        # No agent.emoji: the app shows no default emoji.
        lines.append(f"<b>{esc(agent.name)}</b>, {esc(agent.tagline or agent.description[:80])}")
        row.append(InlineKeyboardButton(agent.name, callback_data=f"agent:{agent.slug}"))
        if len(row) == 2:
            keyboard_rows.append(row)
            row = []
    if row:
        keyboard_rows.append(row)

    await update.message.reply_text(
        "\n".join(lines),
        parse_mode=HTML,
        reply_markup=InlineKeyboardMarkup(keyboard_rows),
    )


async def agent_picked(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    """User tapped a 'Run agent' button, ask them for the input text."""
    query = update.callback_query
    await query.answer()

    slug = query.data.split(":", 1)[1]
    agent = await db_sync_to_async(_get_agent_by_slug)(slug)
    if agent is None:
        await query.edit_message_text("That agent is no longer available.")
        return ConversationHandler.END

    context.user_data["pending_agent_slug"] = slug
    await query.edit_message_text(
        f"<b>{esc(agent.name)}</b>, send me the text you'd like me to run "
        f"this on. Use /cancel to abort.",
        parse_mode=HTML,
    )
    return ASK_INPUT


async def agent_run(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    """User sent the input text, execute the agent's LLM call and reply."""
    slug = context.user_data.pop("pending_agent_slug", None)
    if not slug:
        await update.message.reply_text("No agent in flight. Try /agents again.")
        return ConversationHandler.END

    agent = await db_sync_to_async(_get_agent_by_slug)(slug)
    if agent is None:
        await update.message.reply_text("Agent went away. Try /agents again.")
        return ConversationHandler.END

    user_text = (update.message.text or "").strip()
    if not user_text:
        await update.message.reply_text("Please send the text to process.")
        return ASK_INPUT

    tg_user = update.effective_user
    user, _ = await db_sync_to_async(get_or_create_telegram_user)(
        telegram_id=tg_user.id,
        first_name=tg_user.first_name or "",
    )

    await update.message.chat.send_action("typing")
    # The LLM call runs on a worker thread, not the event loop; the pool's
    # call-log write there is why _run_agent_sync is a db_worker.
    reply = await asyncio.to_thread(_run_agent_sync, agent, user_text, user=user)

    await reply_long(update.message, reply or "(no response)")

    return ConversationHandler.END


async def agent_cancel(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    context.user_data.pop("pending_agent_slug", None)
    await update.message.reply_text("Cancelled. Use /agents to start over.")
    return ConversationHandler.END


def agents_conversation_handler() -> ConversationHandler:
    """Wires up the /agents flow: list → pick → input → run."""
    return ConversationHandler(
        entry_points=[CallbackQueryHandler(agent_picked, pattern=r"^agent:")],
        states={
            ASK_INPUT: [
                MessageHandler(filters.TEXT & ~filters.COMMAND, agent_run),
            ],
        },
        fallbacks=[CommandHandler("cancel", agent_cancel)],
        per_message=False,
    )
