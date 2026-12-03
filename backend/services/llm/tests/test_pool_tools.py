import json
from dataclasses import asdict

import pytest
from django.test import override_settings

from apps.aipool.models import AICall
from services.llm.base import LLMResponse
from services.llm.pool import _estimate_tokens
from services.llm.tools import ToolCall, ToolSpec

from .test_pool import (
    DASH,
    FLASH_LITE,
    FLASH_LITE_2,
    GEMMA_31,
    USER,
    Fakes,
    _keys_and_cache,  # noqa: F401
    make_pool,
    outcomes,
)

pytestmark = pytest.mark.django_db

TOOLS = [ToolSpec("weather", "Look up weather", {"type": "object", "properties": {}})]
CALL = ToolCall(id="c1", name="weather", arguments={"city": "Paris" + DASH})


class ToolFakes(Fakes):
    """Fakes whose providers also answer generate_with_tools with scripted text."""

    def script(self, model_id, *results):
        super().script(model_id, *results)
        fake = self[model_id]
        fake.generate_with_tools = lambda messages, system_prompt, tools, *, timeout=None: (
            fake._play("tools", messages, system_prompt, timeout, tools=tools)
        )


def tool_pool(fakes, check=None):
    return make_pool(fakes, job="tools", check=check)


def reply_with(fakes, model_id, calls):
    """Make the model answer with tool calls and empty content."""
    fake = fakes[model_id]

    def generate_with_tools(messages, system_prompt, tools, *, timeout=None):
        fake._play("tools", messages, system_prompt, timeout)
        return LLMResponse(
            content="", provider="fake", tokens_used=10, tool_calls=tuple(calls), input_tokens=10
        )

    fake.generate_with_tools = generate_with_tools


def test_generate_with_tools_skips_models_without_tools():
    jobs = {"tools": [GEMMA_31, FLASH_LITE]}
    with override_settings(AI_POOL_JOBS=jobs):
        fakes = ToolFakes()
        reply = tool_pool(fakes).generate_with_tools(USER, "Tutor.", TOOLS)
    assert reply.model == FLASH_LITE
    assert GEMMA_31 not in fakes.log
    assert fakes[FLASH_LITE].calls[0]["tools"] == TOOLS


def test_tool_call_reply_is_not_bad_output():
    fakes = ToolFakes()
    reply_with(fakes, FLASH_LITE, [CALL])
    seen = []

    def check(content):
        seen.append(content)
        return False

    reply = tool_pool(fakes, check=check).generate_with_tools(USER, "Tutor.", TOOLS)
    assert reply.content == ""
    assert reply.tool_calls == (CALL,)
    assert reply.tool_calls[0].arguments["city"].endswith(DASH)
    assert reply.model == FLASH_LITE
    assert seen == []
    assert outcomes() == [(FLASH_LITE, "answered")]
    assert not AICall.objects.filter(outcome="bad_output").exists()


def test_final_reply_goes_through_check_and_cleaning():
    fakes = ToolFakes(**{FLASH_LITE: ["Salut " + DASH + " ca va"]})
    reply = tool_pool(fakes).generate_with_tools(USER, "Tutor.", TOOLS)
    assert DASH not in reply.content
    assert reply.model == FLASH_LITE

    AICall.objects.all().delete()
    fakes = ToolFakes(**{FLASH_LITE: ["mauvais"], FLASH_LITE_2: ["bon"]})
    reply = tool_pool(fakes, check=lambda text: text == "bon").generate_with_tools(
        USER, "Tutor.", TOOLS
    )
    assert reply.model == FLASH_LITE_2
    assert outcomes() == [(FLASH_LITE, "bad_output"), (FLASH_LITE_2, "answered")]


def test_token_estimate_counts_tool_turns():
    plain = _estimate_tokens("", USER)
    messages = [
        *USER,
        {"role": "assistant", "content": "", "tool_calls": [CALL]},
        {"role": "tool", "tool_call_id": "c1", "name": "weather", "content": "Sunny"},
    ]
    with_tools = _estimate_tokens("", messages)
    call_chars = len(json.dumps(asdict(CALL), ensure_ascii=False))
    without_call = _estimate_tokens("", [*USER, {"role": "assistant", "content": ""}, messages[2]])
    assert with_tools - without_call >= call_chars // 4 - 1
    assert with_tools > plain
