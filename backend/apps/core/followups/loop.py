"""One follow-up: ask the AI, run the tools it calls, store the answer.

The model may call tools for up to MAX_TOOL_STEPS steps; at a limit it is called once
more without tools and told to answer. Steps are saved as they go, so the page can show
them while the loop runs. Logs carry the follow-up id and status only, never its text.
"""

import logging
import time
from dataclasses import replace

from django.utils import timezone

from apps.assistant.blocks import extract_blocks, mix_quizzes
from apps.core.followups.limits import (
    MAX_AI_CALLS,
    MAX_CALLS_PER_STEP,
    MAX_SECONDS,
    MAX_TOOL_STEPS,
    TOOL_STEP_CUTOFF_SECONDS,
    stale_cutoff,
)
from apps.core.followups.prompts import ANSWER_NOW, build_messages
from apps.core.followups.tools import TOOL_SPECS, context_for, run_tool, step_arg
from apps.core.models import FollowUp
from services.llm.factory import create_llm_router

logger = logging.getLogger(__name__)

TOO_MANY_CALLS = "Too many calls in one step"
PRACTICE_SIZE = 3
# The lesson cards an answer may show; quizzes become practice, other types are dropped.
KEPT_BLOCK_TYPES = ("audio", "vocab_card", "expression", "conjugation_table")


class _OutOfTime(Exception):
    """No AI call may start after MAX_SECONDS."""


def same_prompt(a: str, b: str) -> bool:
    """True when two prompts match with case and spaces ignored."""
    return "".join(a.split()).lower() == "".join(b.split()).lower()


def practice_items(blocks: list[dict], anchor_prompt: str) -> list[dict]:
    """The quiz blocks' mcq questions as practice items, without a repeat of the anchor."""
    items = []
    for block in blocks:
        if block.get("type") != "quiz":
            continue
        for question in block["questions"]:
            if question["kind"] != "mcq" or same_prompt(question["prompt"], anchor_prompt):
                continue
            items.append(
                {
                    "id": str(len(items) + 1),
                    "kind": "mcq",
                    "prompt": question["prompt"],
                    "options": question["options"],
                    "correct": question["options"][question["correct"]],
                    "explanation": question.get("explanation", ""),
                }
            )
            if len(items) == PRACTICE_SIZE:
                return items
    return items


def _kept_blocks(blocks: list[dict]) -> list[dict]:
    return [b for b in blocks if b.get("type") in KEPT_BLOCK_TYPES]


def reply_check(kind: str, anchor_prompt: str):
    """The pool's check for a final reply: what the follow-up needs to be usable."""

    def check(content: str) -> bool:
        prose, blocks = extract_blocks(content)
        if kind == "more":
            return bool(practice_items(blocks, anchor_prompt))
        return bool(prose.strip()) or bool(_kept_blocks(blocks))

    return check


def _provisional_arg(call) -> str:
    for name in ("word", "verb", "key"):
        value = call.arguments.get(name)
        if isinstance(value, str) and value.strip():
            return step_arg(value.strip())
    return ""


class _Run:
    def __init__(self, followup: FollowUp, monotonic):
        self.followup = followup
        self.monotonic = monotonic
        self.started = monotonic()
        self.ctx = context_for(followup)
        if followup.item_id and self.ctx.item is None:
            raise LookupError("the anchored question is gone")
        self.system, self.messages = build_messages(self.ctx)
        anchor_prompt = str((self.ctx.item or {}).get("prompt", ""))
        self.check = reply_check(followup.kind, anchor_prompt)
        self.anchor_prompt = anchor_prompt
        self.pool = create_llm_router("tools", "live", check=self.check, in_request=True)
        self.steps = 0

    def elapsed(self) -> float:
        return self.monotonic() - self.started

    def call(self, tools):
        if self.elapsed() >= MAX_SECONDS:
            raise _OutOfTime
        self.followup.ai_calls += 1
        self.followup.save(update_fields=["ai_calls"])
        return self.pool.generate_with_tools(self.messages, self.system, tools)

    def save_steps(self) -> None:
        self.followup.save(update_fields=["steps"])

    def step(self, reply) -> None:
        """Run one step's calls; every call gets a result, the extra ones a refusal."""
        self.steps += 1
        calls = [
            replace(call, id=f"s{self.steps}c{n}")
            for n, call in enumerate(reply.tool_calls, start=1)
        ]
        self.messages.append(
            {"role": "assistant", "content": reply.content or "", "tool_calls": calls}
        )
        ran = calls[:MAX_CALLS_PER_STEP]
        first = len(self.followup.steps)
        self.followup.steps = [
            *self.followup.steps,
            *({"tool": c.name, "arg": _provisional_arg(c), "done": False} for c in ran),
        ]
        self.save_steps()
        for index, call in enumerate(calls):
            if index < MAX_CALLS_PER_STEP:
                result = run_tool(self.ctx, call)
                self.followup.steps[first + index] = result.step
                self.save_steps()
                content = result.text
            else:
                content = TOO_MANY_CALLS
            self.messages.append(
                {"role": "tool", "tool_call_id": call.id, "name": call.name, "content": content}
            )

    def answer(self) -> str:
        reply = self.call(TOOL_SPECS)
        while (
            reply.tool_calls
            and self.steps < MAX_TOOL_STEPS
            and self.followup.ai_calls < MAX_AI_CALLS - 1
            and self.elapsed() < TOOL_STEP_CUTOFF_SECONDS
        ):
            self.step(reply)
            reply = self.call(TOOL_SPECS)
        if reply.tool_calls:
            self.messages.append({"role": "user", "content": ANSWER_NOW})
            reply = self.call([])
        return reply.content or ""


def run_followup(followup_id: int, *, monotonic=time.monotonic) -> None:
    """Answer one pending follow-up; it ends `done` or `failed`. Never raises."""
    try:
        _run_followup(followup_id, monotonic)
    except Exception:
        # The id only: the row may be gone (its session deleted mid-run).
        logger.warning("Follow-up %s could not be stored", followup_id)


def _run_followup(followup_id: int, monotonic) -> None:
    # Only a fresh pending row is run; a stale one (a task that waited too long) never is.
    cutoff = stale_cutoff()
    pending = FollowUp.objects.filter(pk=followup_id, status="pending")
    claimed = pending.filter(created_at__gt=cutoff).update(status="running")
    if not claimed:
        if pending.filter(created_at__lte=cutoff).update(
            status="failed", finished_at=timezone.now()
        ):
            logger.info("Follow-up %s: stale, failed", followup_id)
        else:
            logger.info("Follow-up %s: nothing to run", followup_id)
        return
    followup = FollowUp.objects.get(pk=followup_id)
    try:
        run = _Run(followup, monotonic)
        content = run.answer()
        if not run.check(content):
            raise ValueError("unusable reply")
        prose, blocks = extract_blocks(content)
        followup.answer = prose
        followup.blocks = _kept_blocks(blocks)
        if followup.kind == "more":
            followup.practice = practice_items(mix_quizzes(blocks, prose), run.anchor_prompt)
        followup.status = "done"
    except Exception as exc:  # PoolExhausted, no model, the time limit, a bad reply
        # The type only: a message or traceback can carry the question or reply text.
        logger.warning("Follow-up %s stopped: %s", followup.pk, type(exc).__name__)
        followup.answer = ""
        followup.blocks = []
        followup.practice = []
        followup.status = "failed"
    followup.finished_at = timezone.now()
    followup.save(
        update_fields=["status", "answer", "blocks", "practice", "ai_calls", "finished_at"]
    )
    logger.info("Follow-up %s: %s", followup.pk, followup.status)
