"""Native JSON mode: the pool passes json=True to the providers that support it (#86)."""

import json
from unittest.mock import MagicMock, patch

import httpx
import pytest
from django.core.cache import cache

from services.llm.base import BaseProvider, LLMResponse
from services.llm.gemini import GeminiProvider
from services.llm.openai_compat import OpenAICompatibleProvider
from services.llm.pool import AIPool

MESSAGES = [{"role": "user", "content": "chat"}]


def _openai(seen):
    def handler(request):
        seen.append(json.loads(request.content))
        reply = {"choices": [{"message": {"content": '{"a": 1}'}}], "usage": {}}
        return httpx.Response(200, json=reply)

    return OpenAICompatibleProvider(
        "fake-key",
        "openai/gpt-oss-120b",
        base_url="https://llm.example.test/v1",
        name="groq",
        transport=httpx.MockTransport(handler),
    )


def test_openai_compatible_asks_for_a_json_object():
    seen = []
    provider = _openai(seen)
    provider.generate(MESSAGES, "Reply in JSON.", json=True)
    provider.generate(MESSAGES, "Reply in prose.")
    assert seen[0]["response_format"] == {"type": "json_object"}
    assert "response_format" not in seen[1]


def test_openai_compatible_skips_json_mode_when_no_message_says_json():
    # Groq answers JSON mode with a 400 when no message holds the word "json".
    seen = []
    provider = _openai(seen)
    provider.generate([{"role": "user", "content": "Bonjour"}], "Reply briefly.", json=True)
    provider.generate([{"role": "user", "content": "Reply in Json."}], "Tutor.", json=True)
    provider.generate([{"role": "user", "content": "Bonjour"}], "Return ONLY JSON.", json=True)
    assert "response_format" not in seen[0]
    assert seen[1]["response_format"] == {"type": "json_object"}
    assert seen[2]["response_format"] == {"type": "json_object"}


def _gemini(MockClient, model):
    client = MagicMock()
    MockClient.return_value = client
    reply = MagicMock()
    reply.text = '{"a": 1}'
    client.models.generate_content.return_value = reply
    return GeminiProvider(api_key="fake-key", model=model), client


@patch("services.llm.gemini.genai.Client")
def test_gemini_asks_for_application_json(MockClient):
    provider, client = _gemini(MockClient, "gemini-3.1-flash-lite")
    provider.generate(MESSAGES, "Reply in JSON.", json=True)
    assert client.models.generate_content.call_args.kwargs["config"].response_mime_type == (
        "application/json"
    )
    provider.generate(MESSAGES, "Reply in prose.")
    assert client.models.generate_content.call_args.kwargs["config"].response_mime_type is None


@patch("services.llm.gemini.genai.Client")
def test_gemma_ignores_the_flag(MockClient):
    # Gemma on the Gemini API has no JSON mode: asking would cost a 400.
    provider, client = _gemini(MockClient, "gemma-4-31b-it")
    provider.generate(MESSAGES, "", json=True)
    assert client.models.generate_content.call_args.kwargs["config"].response_mime_type is None


class _Recorder(BaseProvider):
    def __init__(self):
        super().__init__("key", "model")
        self.flags = []

    def generate(self, messages, system_prompt, *, timeout=None, json=False):
        self.flags.append(json)
        return LLMResponse(content='{"a": 1}', provider="fake", tokens_used=1)


@pytest.mark.django_db
def test_the_pool_passes_the_flag(settings):
    settings.GEMINI_API_KEY = "fake-g"
    cache.clear()
    recorder = _Recorder()
    pool = AIPool("light", "background", provider_for=lambda spec: recorder)
    pool.generate(MESSAGES, "Reply in JSON.", json=True)
    pool.generate(MESSAGES, "Reply in prose.")
    assert recorder.flags == [True, False]
    cache.clear()
