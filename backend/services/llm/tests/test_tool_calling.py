"""Tool calling in the provider layer: the neutral format and its translation."""

import base64
import json
from unittest.mock import MagicMock, patch

import httpx
import pytest
from google.genai import errors as genai_errors
from google.genai import types

from services.llm.errors import QuotaExceeded
from services.llm.gemini import GeminiProvider
from services.llm.openai_compat import OpenAICompatibleProvider
from services.llm.tools import ToolCall, ToolSpec

DICTIONARY = ToolSpec(
    name="dictionary",
    description="Look up a French word.",
    parameters={
        "type": "object",
        "properties": {"word": {"type": "string"}},
        "required": ["word"],
    },
)
CONJUGATE = ToolSpec(
    name="conjugate",
    description="Conjugate a French verb.",
    parameters={
        "type": "object",
        "properties": {"verb": {"type": "string"}, "tense": {"type": "string"}},
        "required": ["verb"],
    },
)
TOOLS = [DICTIONARY, CONJUGATE]
QUESTION = [{"role": "user", "content": "What does jardin mean?"}]
SIGNATURE = b"\x01\x02opaque-signature\xff"
ENTRY = '{"lemma": "jardin", "meanings": ["garden"]}'


def _history(call):
    return [
        *QUESTION,
        {"role": "assistant", "content": "", "tool_calls": [call]},
        {"role": "tool", "tool_call_id": call.id, "name": call.name, "content": ENTRY},
    ]


# Gemini


def _gemini(mock_client_cls, *, reply=None, error=None):
    client = MagicMock()
    mock_client_cls.return_value = client
    if error is not None:
        client.models.generate_content.side_effect = error
    else:
        client.models.generate_content.return_value = reply
    return GeminiProvider(api_key="fake-key", model="gemini-3.1-flash-lite"), client


def _gemini_reply(*parts):
    return types.GenerateContentResponse(
        candidates=[types.Candidate(content=types.Content(role="model", parts=list(parts)))],
        usage_metadata=types.GenerateContentResponseUsageMetadata(
            prompt_token_count=20, candidates_token_count=6, total_token_count=26
        ),
    )


def _sent(client):
    kwargs = client.models.generate_content.call_args.kwargs
    return kwargs["contents"], kwargs["config"]


@patch("services.llm.gemini.genai.Client")
def test_gemini_declares_tools_and_reads_calls(MockClient):
    call_part = types.Part(
        function_call=types.FunctionCall(name="dictionary", args={"word": "jardin"}),
        thought_signature=SIGNATURE,
    )
    provider, client = _gemini(MockClient, reply=_gemini_reply(call_part))

    response = provider.generate_with_tools(QUESTION, "You are a tutor.", TOOLS)

    _, config = _sent(client)
    (tool,) = config.tools
    declared = [
        (d.name, d.description, d.parameters_json_schema) for d in tool.function_declarations
    ]
    assert declared == [(s.name, s.description, s.parameters) for s in TOOLS]
    assert config.system_instruction == "You are a tutor."

    (call,) = response.tool_calls
    assert call.id
    assert call == ToolCall(
        id=call.id,
        name="dictionary",
        arguments={"word": "jardin"},
        provider="gemini",
        provider_data={"thought_signature": base64.b64encode(SIGNATURE).decode("ascii")},
    )
    assert response.content == ""
    assert response.provider == "gemini"
    assert (response.input_tokens, response.output_tokens, response.tokens_used) == (20, 6, 26)


@patch("services.llm.gemini.genai.Client")
def test_gemini_call_ids_and_final_text(MockClient):
    reply = _gemini_reply(
        types.Part(function_call=types.FunctionCall(name="dictionary", args={"word": "a"})),
        types.Part(
            function_call=types.FunctionCall(id="g-7", name="conjugate", args={"verb": "b"})
        ),
    )
    provider, _ = _gemini(MockClient, reply=reply)
    first, second = provider.generate_with_tools(QUESTION, "Tutor.", TOOLS).tool_calls
    assert (first.id, second.id) == ("call_0", "g-7")
    assert first.provider_data == {}

    provider, _ = _gemini(MockClient, reply=_gemini_reply(types.Part(text="Un jardin: a garden.")))
    response = provider.generate_with_tools(QUESTION, "Tutor.", TOOLS)
    assert response.content == "Un jardin: a garden."
    assert response.tool_calls == ()


@patch("services.llm.gemini.genai.Client")
def test_gemini_sends_its_own_signature_back(MockClient):
    provider, client = _gemini(MockClient, reply=_gemini_reply(types.Part(text="A garden.")))
    call = ToolCall(
        id="call_0",
        name="dictionary",
        arguments={"word": "jardin"},
        provider="gemini",
        provider_data={"thought_signature": base64.b64encode(SIGNATURE).decode("ascii")},
    )

    provider.generate_with_tools(_history(call), "Tutor.", TOOLS)

    contents, _ = _sent(client)
    question, model_turn, result_turn = contents
    assert question.role == "user"
    assert question.parts[0].text == "What does jardin mean?"

    assert model_turn.role == "model"
    (call_part,) = model_turn.parts
    assert call_part.function_call.name == "dictionary"
    assert call_part.function_call.args == {"word": "jardin"}
    assert call_part.function_call.id == "call_0"
    assert call_part.thought_signature == SIGNATURE

    assert result_turn.role == "user"
    (result_part,) = result_turn.parts
    assert result_part.function_response.name == "dictionary"
    assert result_part.function_response.id == "call_0"
    assert result_part.function_response.response == {"output": ENTRY}


@patch("services.llm.gemini.genai.Client")
def test_gemini_folds_foreign_calls_into_text(MockClient):
    provider, client = _gemini(MockClient, reply=_gemini_reply(types.Part(text="A garden.")))
    call = ToolCall(id="call_1", name="dictionary", arguments={"word": "jardin"}, provider="groq")

    provider.generate_with_tools(_history(call), "Tutor.", TOOLS)

    contents, _ = _sent(client)
    parts = [part for content in contents for part in content.parts]
    assert all(part.function_call is None and part.function_response is None for part in parts)
    _, model_turn, result_turn = contents
    assert model_turn.role == "model"
    assert [p.text for p in model_turn.parts] == ['Looked up: dictionary({"word": "jardin"})']
    assert result_turn.role == "user"
    assert [p.text for p in result_turn.parts] == [f"Result of dictionary: {ENTRY}"]


@patch("services.llm.gemini.genai.Client")
def test_gemini_parallel_results_share_one_turn(MockClient):
    provider, client = _gemini(MockClient, reply=_gemini_reply(types.Part(text="Done.")))
    one = ToolCall(id="call_0", name="dictionary", arguments={"word": "a"}, provider="gemini")
    two = ToolCall(id="call_1", name="conjugate", arguments={"verb": "b"}, provider="gemini")
    messages = [
        *QUESTION,
        {"role": "assistant", "content": "Let me check.", "tool_calls": [one, two]},
        {"role": "tool", "tool_call_id": "call_0", "name": "dictionary", "content": "A"},
        {"role": "tool", "tool_call_id": "call_1", "name": "conjugate", "content": "B"},
    ]

    provider.generate_with_tools(messages, "Tutor.", TOOLS)

    contents, _ = _sent(client)
    _, model_turn, result_turn = contents
    assert model_turn.parts[0].text == "Let me check."
    assert [p.function_call.name for p in model_turn.parts[1:]] == ["dictionary", "conjugate"]
    assert [p.function_response.name for p in result_turn.parts] == ["dictionary", "conjugate"]


# OpenAI-compatible


BASE_URL = "https://llm.example.test/openai/v1"


def _compat(handler):
    return OpenAICompatibleProvider(
        "fake-key",
        "openai/gpt-oss-120b",
        base_url=BASE_URL,
        name="groq",
        transport=httpx.MockTransport(handler),
    )


def _compat_reply(message):
    return {
        "choices": [{"message": {"role": "assistant", **message}}],
        "usage": {"prompt_tokens": 30, "completion_tokens": 8, "total_tokens": 38},
    }


def _recording(message):
    seen = []

    def handler(request):
        seen.append(json.loads(request.content))
        return httpx.Response(200, json=_compat_reply(message))

    return handler, seen


def _openai_call(arguments):
    return {
        "content": None,
        "tool_calls": [
            {
                "id": "call_1",
                "type": "function",
                "function": {"name": "conjugate", "arguments": arguments},
            }
        ],
    }


def test_openai_compat_declares_tools_and_reads_calls():
    handler, seen = _recording(_openai_call('{"verb": "aller"}'))

    response = _compat(handler).generate_with_tools(QUESTION, "You are a tutor.", TOOLS)

    (body,) = seen
    assert body["tools"] == [
        {
            "type": "function",
            "function": {"name": s.name, "description": s.description, "parameters": s.parameters},
        }
        for s in TOOLS
    ]
    assert body["messages"] == [{"role": "system", "content": "You are a tutor."}, *QUESTION]
    assert response.tool_calls == (
        ToolCall("call_1", "conjugate", {"verb": "aller"}, provider="groq"),
    )
    assert response.content == ""
    assert response.provider == "groq"
    assert (response.input_tokens, response.output_tokens, response.tokens_used) == (30, 8, 38)


def test_openai_compat_final_text():
    handler, _ = _recording({"content": "Aller: to go."})
    response = _compat(handler).generate_with_tools(QUESTION, "Tutor.", TOOLS)
    assert response.content == "Aller: to go."
    assert response.tool_calls == ()


def test_openai_compat_bad_arguments_marked_invalid():
    for raw in ("{not json", '["aller"]'):
        handler, _ = _recording(_openai_call(raw))
        (call,) = _compat(handler).generate_with_tools(QUESTION, "Tutor.", TOOLS).tool_calls
        assert call.arguments == {"_invalid": raw}


def test_openai_compat_empty_arguments_are_no_arguments():
    for raw in (None, "", "   \n"):
        handler, _ = _recording(_openai_call(raw))
        (call,) = _compat(handler).generate_with_tools(QUESTION, "Tutor.", TOOLS).tool_calls
        assert call.arguments == {}


def test_openai_compat_sends_history():
    signature = {"thought_signature": base64.b64encode(SIGNATURE).decode("ascii")}
    groq_call = ToolCall("call_1", "conjugate", {"verb": "aller"}, provider="groq")
    gemini_call = ToolCall(
        "call_0", "dictionary", {"word": "jardin"}, provider="gemini", provider_data=signature
    )
    messages = [
        *QUESTION,
        {"role": "assistant", "content": "", "tool_calls": [groq_call]},
        {"role": "tool", "tool_call_id": "call_1", "name": "conjugate", "content": "je vais"},
        {"role": "assistant", "content": "One more.", "tool_calls": [gemini_call]},
        {"role": "tool", "tool_call_id": "call_0", "name": "dictionary", "content": ENTRY},
    ]
    handler, seen = _recording({"content": "Done."})

    _compat(handler).generate_with_tools(messages, "Tutor.", TOOLS)

    (body,) = seen
    assert body["messages"][1:] == [
        *QUESTION,
        {
            "role": "assistant",
            "content": "",
            "tool_calls": [
                {
                    "id": "call_1",
                    "type": "function",
                    "function": {"name": "conjugate", "arguments": '{"verb": "aller"}'},
                }
            ],
        },
        {"role": "tool", "tool_call_id": "call_1", "content": "je vais"},
        {
            "role": "assistant",
            "content": "One more.",
            "tool_calls": [
                {
                    "id": "call_0",
                    "type": "function",
                    "function": {"name": "dictionary", "arguments": '{"word": "jardin"}'},
                }
            ],
        },
        {"role": "tool", "tool_call_id": "call_0", "content": ENTRY},
    ]


# Both providers


@patch("services.llm.gemini.genai.Client")
def test_empty_tools_sends_no_declarations(MockClient):
    provider, client = _gemini(MockClient, reply=_gemini_reply(types.Part(text="A garden.")))
    response = provider.generate_with_tools(QUESTION, "Tutor.", [])
    _, config = _sent(client)
    assert not config.tools
    assert response.content == "A garden."

    handler, seen = _recording({"content": "A garden."})
    response = _compat(handler).generate_with_tools(QUESTION, "Tutor.", [])
    (body,) = seen
    assert "tools" not in body
    assert response.content == "A garden."


@patch("services.llm.gemini.genai.Client")
def test_tool_call_errors_map_like_generate(MockClient):
    quota = genai_errors.ClientError(429, {"error": {"code": 429, "message": "Slow down."}})
    provider, _ = _gemini(MockClient, error=quota)
    with pytest.raises(QuotaExceeded):
        provider.generate_with_tools(QUESTION, "Tutor.", TOOLS)

    def limited(request):
        return httpx.Response(429, json={"error": {"message": "Rate limit reached."}})

    with pytest.raises(QuotaExceeded):
        _compat(limited).generate_with_tools(QUESTION, "Tutor.", TOOLS)
