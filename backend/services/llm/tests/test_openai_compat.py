import json

import httpx
import pytest

from services.llm.errors import (
    AccessDenied,
    ProviderFailed,
    ProviderTimeout,
    ProviderUnreachable,
    QuotaExceeded,
    RequestRejected,
)
from services.llm.openai_compat import OpenAICompatibleProvider

BASE_URL = "https://llm.example.test/openai/v1"
MESSAGES = [{"role": "user", "content": "Corrige: je suis alle"}]


def _provider(handler):
    return OpenAICompatibleProvider(
        "fake-key",
        "openai/gpt-oss-120b",
        base_url=BASE_URL,
        name="groq",
        transport=httpx.MockTransport(handler),
    )


def _reply(content="Je suis alle.", prompt_tokens=12, completion_tokens=5):
    return {
        "choices": [{"message": {"role": "assistant", "content": content}}],
        "usage": {
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "total_tokens": prompt_tokens + completion_tokens,
        },
    }


def _quota_error(message, headers=None):
    body = {"error": {"message": message, "type": "tokens", "code": "rate_limit_exceeded"}}
    return lambda request: httpx.Response(429, json=body, headers=headers or {})


def test_reply_and_tokens():
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(200, json=_reply())

    result = _provider(handler).generate(MESSAGES, "You are a tutor.")

    assert result.content == "Je suis alle."
    assert result.provider == "groq"
    assert result.model == "openai/gpt-oss-120b"
    assert result.input_tokens == 12
    assert result.output_tokens == 5
    assert result.tokens_used == 17

    (request,) = seen
    assert request.method == "POST"
    assert str(request.url) == f"{BASE_URL}/chat/completions"
    assert request.headers["authorization"] == "Bearer fake-key"
    body = json.loads(request.content)
    assert body["model"] == "openai/gpt-oss-120b"
    assert body["messages"][0] == {"role": "system", "content": "You are a tutor."}
    assert body["messages"][1:] == MESSAGES


def test_quota_scopes():
    day = _quota_error(
        "Rate limit reached for model `openai/gpt-oss-120b` on tokens per day (TPD): "
        "Limit 200000, Used 199990, Requested 500."
    )
    with pytest.raises(QuotaExceeded) as caught:
        _provider(day).generate(MESSAGES, "Tutor.")
    assert caught.value.scope == "day"
    assert caught.value.retry_after is None

    minute = _quota_error(
        "Rate limit reached for model `openai/gpt-oss-120b` on requests per minute (RPM): "
        "Limit 30, Used 30, Requested 1.",
        headers={"retry-after": "7"},
    )
    with pytest.raises(QuotaExceeded) as caught:
        _provider(minute).generate(MESSAGES, "Tutor.")
    assert caught.value.scope == "minute"
    assert caught.value.retry_after == 7.0

    unclear = _quota_error("Too many requests.")
    with pytest.raises(QuotaExceeded) as caught:
        _provider(unclear).generate(MESSAGES, "Tutor.")
    assert caught.value.scope is None


def test_quota_markers_ignore_lowercase_ids():
    org = "Rate limit reached in organization `org_01hrpdtpd9`. Too many requests."
    with pytest.raises(QuotaExceeded) as caught:
        _provider(_quota_error(org)).generate(MESSAGES, "Tutor.")
    assert caught.value.scope is None

    minute = "In organization `org_01hrpd`: requests per minute (RPM): Limit 30."
    with pytest.raises(QuotaExceeded) as caught:
        _provider(_quota_error(minute)).generate(MESSAGES, "Tutor.")
    assert caught.value.scope == "minute"


def _status(code):
    return lambda request: httpx.Response(code, json={"error": {"message": "no"}})


def test_client_errors_are_typed():
    with pytest.raises(RequestRejected):
        _provider(_status(400)).generate(MESSAGES, "Tutor.")
    for code in (401, 403, 404):
        with pytest.raises(AccessDenied):
            _provider(_status(code)).generate(MESSAGES, "Tutor.")
    for code in (409, 500):
        with pytest.raises(ProviderFailed) as caught:
            _provider(_status(code)).generate(MESSAGES, "Tutor.")
        assert not isinstance(caught.value, (RequestRejected, AccessDenied))


def test_server_error_and_timeout():
    def unavailable(request):
        return httpx.Response(503, json={"error": {"message": "over capacity"}})

    with pytest.raises(ProviderFailed):
        _provider(unavailable).generate(MESSAGES, "Tutor.")

    def slow(request):
        raise httpx.ReadTimeout("read timed out", request=request)

    with pytest.raises(ProviderTimeout):
        _provider(slow).generate(MESSAGES, "Tutor.")

    def refused(request):
        raise httpx.ConnectError("connection refused", request=request)

    with pytest.raises(ProviderUnreachable):
        _provider(refused).generate(MESSAGES, "Tutor.")


def test_other_client_error_and_bad_body_fail():
    def unauthorized(request):
        return httpx.Response(401, json={"error": {"message": "invalid key"}})

    with pytest.raises(ProviderFailed):
        _provider(unauthorized).generate(MESSAGES, "Tutor.")

    def garbled(request):
        return httpx.Response(200, text="not json")

    with pytest.raises(ProviderFailed):
        _provider(garbled).generate(MESSAGES, "Tutor.")


def test_timeout_is_passed():
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(200, json=_reply())

    _provider(handler).generate(MESSAGES, "Tutor.", timeout=7.5)

    assert seen[0].extensions["timeout"] == httpx.Timeout(7.5).as_dict()


def test_no_vision():
    provider = _provider(lambda request: httpx.Response(200, json=_reply()))
    with pytest.raises(NotImplementedError):
        provider.generate_with_image(MESSAGES, b"img", "image/jpeg", "Tutor.")


def test_one_http_client_serves_every_request(monkeypatch):
    """Connections are pooled: one httpx.Client per provider, timeout per request (#85)."""
    timeouts = []

    def handler(request):
        timeouts.append(request.extensions["timeout"]["read"])
        return httpx.Response(200, json=_reply())

    built = []
    real_client = httpx.Client

    def counting_client(*args, **kwargs):
        built.append(kwargs)
        return real_client(*args, **kwargs)

    monkeypatch.setattr(httpx, "Client", counting_client)
    provider = _provider(handler)
    provider.generate(MESSAGES, "Tutor.", timeout=7)
    provider.generate(MESSAGES, "Tutor.", timeout=11)
    assert len(built) == 1
    assert timeouts == [7, 11]
