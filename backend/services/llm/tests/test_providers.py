from unittest.mock import MagicMock, patch

import httpx
import pytest
from google.genai import errors as genai_errors
from google.genai import types

from services.llm.base import BaseProvider, LLMResponse
from services.llm.errors import (
    ProviderFailed,
    ProviderTimeout,
    ProviderUnreachable,
    QuotaExceeded,
)
from services.llm.gemini import GeminiProvider
from services.llm.router import ProviderRouter


class TestLLMResponse:
    def test_llm_response_fields(self):
        resp = LLMResponse(
            content="Bonjour!",
            provider="gemini",
            tokens_used=42,
        )
        assert resp.content == "Bonjour!"
        assert resp.provider == "gemini"
        assert resp.tokens_used == 42
        assert (resp.model, resp.input_tokens, resp.output_tokens) == ("", 0, 0)


class TestBaseProvider:
    def test_cannot_instantiate_abstract(self):
        with pytest.raises(TypeError):
            BaseProvider(api_key="key", model="model")


class TestGeminiProvider:
    @patch("services.llm.gemini.genai.Client")
    def test_generate_success(self, MockClient):
        mock_client = MagicMock()
        MockClient.return_value = mock_client

        mock_response = MagicMock()
        mock_response.text = "Bonjour, comment allez-vous?"
        mock_response.usage_metadata.total_token_count = 25
        mock_client.models.generate_content.return_value = mock_response

        provider = GeminiProvider(api_key="fake-key", model="gemini-2.0-flash")
        result = provider.generate(
            messages=[{"role": "user", "content": "Hello"}],
            system_prompt="You are a French tutor.",
        )

        assert result.content == "Bonjour, comment allez-vous?"
        assert result.provider == "gemini"
        assert result.tokens_used == 25
        MockClient.assert_called_once_with(api_key="fake-key")

    @patch("services.llm.gemini.genai.Client")
    def test_generate_raises_on_api_error(self, MockClient):
        mock_client = MagicMock()
        MockClient.return_value = mock_client
        mock_client.models.generate_content.side_effect = Exception("Rate limit exceeded")

        provider = GeminiProvider(api_key="fake-key", model="gemini-2.0-flash")
        with pytest.raises(Exception, match="Rate limit exceeded"):
            provider.generate(
                messages=[{"role": "user", "content": "Hello"}],
                system_prompt="You are a French tutor.",
            )


def _gemini(mock_client_cls, *, reply=None, error=None):
    client = MagicMock()
    mock_client_cls.return_value = client
    if error is not None:
        client.models.generate_content.side_effect = error
    else:
        client.models.generate_content.return_value = reply
    return GeminiProvider(api_key="fake-key", model="gemini-3.1-flash-lite"), client


def _gemini_reply(text="Bonjour.", prompt_tokens=11, output_tokens=4):
    reply = MagicMock()
    reply.text = text
    reply.usage_metadata = types.GenerateContentResponseUsageMetadata(
        prompt_token_count=prompt_tokens,
        candidates_token_count=output_tokens,
        total_token_count=prompt_tokens + output_tokens,
    )
    return reply


def _quota_error(quota_id):
    return genai_errors.ClientError(
        429,
        {
            "error": {
                "code": 429,
                "message": "You exceeded your current quota.",
                "status": "RESOURCE_EXHAUSTED",
                "details": [
                    {
                        "@type": "type.googleapis.com/google.rpc.QuotaFailure",
                        "violations": [
                            {
                                "quotaMetric": "generativelanguage.googleapis.com/requests",
                                "quotaId": quota_id,
                            }
                        ],
                    }
                ],
            }
        },
    )


MESSAGES = [{"role": "user", "content": "Hello"}]


class TestGeminiTypedErrors:
    @patch("services.llm.gemini.genai.Client")
    def test_gemini_quota_scope_from_quota_id(self, MockClient):
        day_id = "GenerateRequestsPerDayPerProjectPerModel-FreeTier"
        provider, _ = _gemini(MockClient, error=_quota_error(day_id))
        with pytest.raises(QuotaExceeded) as caught:
            provider.generate(MESSAGES, "Tutor.")
        assert caught.value.scope == "day"

        minute_id = "GenerateRequestsPerMinutePerProjectPerModel-FreeTier"
        provider, _ = _gemini(MockClient, error=_quota_error(minute_id))
        with pytest.raises(QuotaExceeded) as caught:
            provider.generate(MESSAGES, "Tutor.")
        assert caught.value.scope == "minute"

        bare = genai_errors.ClientError(429, {"error": {"code": 429, "message": "Slow down."}})
        provider, _ = _gemini(MockClient, error=bare)
        with pytest.raises(QuotaExceeded) as caught:
            provider.generate(MESSAGES, "Tutor.")
        assert caught.value.scope is None

    @patch("services.llm.gemini.genai.Client")
    def test_gemini_server_error(self, MockClient):
        error = genai_errors.ServerError(503, {"error": {"code": 503, "message": "Overloaded."}})
        provider, _ = _gemini(MockClient, error=error)
        with pytest.raises(ProviderFailed):
            provider.generate(MESSAGES, "Tutor.")

        not_found = genai_errors.ClientError(404, {"error": {"code": 404, "message": "No model."}})
        provider, _ = _gemini(MockClient, error=not_found)
        with pytest.raises(ProviderFailed):
            provider.generate(MESSAGES, "Tutor.")

    @patch("services.llm.gemini.genai.Client")
    def test_gemini_network_errors(self, MockClient):
        request = httpx.Request("POST", "https://gemini.example.test")
        provider, _ = _gemini(MockClient, error=httpx.ReadTimeout("slow", request=request))
        with pytest.raises(ProviderTimeout):
            provider.generate(MESSAGES, "Tutor.")

        provider, _ = _gemini(MockClient, error=httpx.ConnectError("refused", request=request))
        with pytest.raises(ProviderUnreachable):
            provider.generate_with_image(MESSAGES, b"img", "image/jpeg", "Tutor.")

    @patch("services.llm.gemini.genai.Client")
    def test_gemini_response_tokens_and_model(self, MockClient):
        provider, _ = _gemini(MockClient, reply=_gemini_reply())
        result = provider.generate(MESSAGES, "Tutor.")

        assert result.content == "Bonjour."
        assert result.provider == "gemini"
        assert result.model == "gemini-3.1-flash-lite"
        assert result.input_tokens == 11
        assert result.output_tokens == 4
        assert result.tokens_used == 15

        vision = provider.generate_with_image(MESSAGES, b"img", "image/jpeg", "Tutor.")
        assert (vision.model, vision.input_tokens, vision.output_tokens) == (
            "gemini-3.1-flash-lite",
            11,
            4,
        )

    @patch("services.llm.gemini.genai.Client")
    def test_gemini_timeout_in_request_config(self, MockClient):
        provider, client = _gemini(MockClient, reply=_gemini_reply())

        provider.generate(MESSAGES, "Tutor.", timeout=15)
        config = client.models.generate_content.call_args.kwargs["config"]
        assert config.http_options.timeout == 15000
        assert config.system_instruction == "Tutor."

        provider.generate_with_image(MESSAGES, b"img", "image/jpeg", "Tutor.", timeout=2.5)
        config = client.models.generate_content.call_args.kwargs["config"]
        assert config.http_options.timeout == 2500

        provider.generate(MESSAGES, "Tutor.")
        config = client.models.generate_content.call_args.kwargs["config"]
        assert config.http_options is None

    @patch("services.llm.gemini.genai.Client")
    def test_gemini_empty_system_prompt_is_not_sent(self, MockClient):
        # Gemma takes no system instruction; the pool folds it into the
        # first user message and passes an empty one.
        provider, client = _gemini(MockClient, reply=_gemini_reply())
        provider.generate(MESSAGES, "")
        config = client.models.generate_content.call_args.kwargs["config"]
        assert config.system_instruction is None


class TestProviderRouter:
    def test_generate_uses_primary(self):
        primary = MagicMock()
        primary.generate.return_value = LLMResponse(
            content="From primary",
            provider="gemini",
            tokens_used=10,
        )
        fallback = MagicMock()

        router = ProviderRouter(primary=primary, fallback=fallback)
        result = router.generate(
            messages=[{"role": "user", "content": "Hi"}],
            system_prompt="Prompt.",
        )

        assert result.content == "From primary"
        assert result.provider == "gemini"
        primary.generate.assert_called_once()
        fallback.generate.assert_not_called()

    def test_generate_falls_back_on_primary_error(self):
        primary = MagicMock()
        primary.generate.side_effect = Exception("Rate limit")
        fallback = MagicMock()
        fallback.generate.return_value = LLMResponse(
            content="From fallback",
            provider="groq",
            tokens_used=20,
        )

        router = ProviderRouter(primary=primary, fallback=fallback)
        result = router.generate(
            messages=[{"role": "user", "content": "Hi"}],
            system_prompt="Prompt.",
        )

        assert result.content == "From fallback"
        assert result.provider == "groq"
        primary.generate.assert_called_once()
        fallback.generate.assert_called_once()

    def test_generate_raises_when_both_fail(self):
        primary = MagicMock()
        primary.generate.side_effect = Exception("Primary down")
        fallback = MagicMock()
        fallback.generate.side_effect = Exception("Fallback down")

        router = ProviderRouter(primary=primary, fallback=fallback)
        with pytest.raises(Exception, match="Fallback down"):
            router.generate(
                messages=[{"role": "user", "content": "Hi"}],
                system_prompt="Prompt.",
            )

    def test_generate_works_without_fallback(self):
        primary = MagicMock()
        primary.generate.return_value = LLMResponse(
            content="Solo",
            provider="gemini",
            tokens_used=5,
        )

        router = ProviderRouter(primary=primary, fallback=None)
        result = router.generate(
            messages=[{"role": "user", "content": "Hi"}],
            system_prompt="Prompt.",
        )

        assert result.content == "Solo"

    def test_raises_when_no_fallback_and_primary_fails(self):
        primary = MagicMock()
        primary.generate.side_effect = Exception("Down")

        router = ProviderRouter(primary=primary, fallback=None)
        with pytest.raises(Exception, match="Down"):
            router.generate(
                messages=[{"role": "user", "content": "Hi"}],
                system_prompt="Prompt.",
            )
