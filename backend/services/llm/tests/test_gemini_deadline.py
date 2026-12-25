"""The two time limits of a Gemini request, as they leave the SDK.

httpx gives up after the time the caller gave. The X-Server-Timeout header is
the deadline the Gemini API sets for itself: it answers 400 to one under 10 s.
A fake transport stands in for the network.
"""

import httpx
import pytest
from django.core.cache import cache
from google.genai import types
from google.genai.client import Client  # the guard in conftest.py blocks genai.Client

from apps.aipool.models import AICall
from services.llm.errors import ProviderTimeout, RequestRejected
from services.llm.gemini import GeminiProvider
from services.llm.pool import AIPool
from services.llm.tools import ToolSpec

MESSAGES = [{"role": "user", "content": "Bonjour"}]
TOOL = ToolSpec(name="look_up", description="Look up a word.", parameters={"type": "object"})
FIRST, SECOND = "gemini-3.1-flash-lite", "gemini-3.5-flash-lite"

CALLS = {
    "text": lambda provider, limit: provider.generate(MESSAGES, "Tutor.", timeout=limit),
    "image": lambda provider, limit: provider.generate_with_image(
        MESSAGES, b"img", "image/jpeg", "Tutor.", timeout=limit
    ),
    "tools": lambda provider, limit: provider.generate_with_tools(
        MESSAGES, "Tutor.", [TOOL], timeout=limit
    ),
}


class FakeGoogle:
    """Answers like the Gemini API; a model in `slow` runs into our time limit."""

    def __init__(self, slow=(), on_slow=lambda seconds: None):
        self.slow = slow
        self.on_slow = on_slow
        self.requests = []

    def __call__(self, request):
        self.requests.append(request)
        deadline = request.headers.get("X-Server-Timeout")
        if deadline is not None and int(deadline) < 10:
            error = {"code": 400, "message": "too short", "status": "INVALID_ARGUMENT"}
            return httpx.Response(400, json={"error": error})
        if any(model in str(request.url) for model in self.slow):
            self.on_slow(request.extensions["timeout"]["read"])
            raise httpx.ReadTimeout("slow", request=request)
        content = {"role": "model", "parts": [{"text": "Bonjour."}]}
        return httpx.Response(200, json={"candidates": [{"content": content}]})

    def provider(self, monkeypatch, model=FIRST):
        http = httpx.Client(transport=httpx.MockTransport(self))
        options = types.HttpOptions(httpx_client=http)
        with monkeypatch.context() as patch:
            patch.setattr(
                "services.llm.gemini.genai.Client",
                lambda api_key: Client(api_key=api_key, http_options=options),
            )
            return GeminiProvider(api_key="fake-key", model=model)


@pytest.mark.parametrize("call", CALLS.values(), ids=CALLS.keys())
@pytest.mark.parametrize(
    ("limit", "server"), [(2.5, "10"), (5, "10"), (10, "10"), (10.2, "11"), (15, "15"), (60, "60")]
)
def test_we_stop_at_the_limit_and_the_server_deadline_is_never_under_10s(
    monkeypatch, call, limit, server
):
    google = FakeGoogle()
    assert call(google.provider(monkeypatch), limit).content == "Bonjour."
    (request,) = google.requests
    assert request.headers["X-Server-Timeout"] == server
    assert set(request.extensions["timeout"].values()) == {limit}
    assert request.headers["x-goog-api-key"] == "fake-key"


def test_no_limit_sends_no_server_deadline(monkeypatch):
    google = FakeGoogle()
    google.provider(monkeypatch).generate(MESSAGES, "Tutor.")
    assert "X-Server-Timeout" not in google.requests[0].headers


@pytest.mark.parametrize("limit", [4, 15])
def test_our_own_time_out_is_a_provider_timeout(monkeypatch, limit):
    provider = FakeGoogle(slow=[FIRST]).provider(monkeypatch)
    with pytest.raises(ProviderTimeout) as raised:
        provider.generate(MESSAGES, "Tutor.", timeout=limit)
    assert not isinstance(raised.value, RequestRejected)


@pytest.mark.django_db
def test_after_a_slow_first_model_the_second_gemini_model_answers(monkeypatch, settings):
    """5 s are left after the first: the API must not refuse the second for it."""
    settings.GEMINI_API_KEY = "fake-key"
    settings.GROQ_API_KEY = ""
    cache.clear()
    now = [1000.0]

    def pass_time(seconds):
        now[0] += seconds

    google = FakeGoogle(slow=[FIRST], on_slow=pass_time)
    pool = AIPool(
        "chat",
        monotonic=lambda: now[0],
        provider_for=lambda spec: google.provider(monkeypatch, spec.model),
    )
    assert pool.generate(MESSAGES, "Tutor.").model == SECOND
    assert [r.extensions["timeout"]["read"] for r in google.requests] == [15, 5]
    outcomes = AICall.objects.order_by("id").values_list("model_id", "outcome")
    assert list(outcomes) == [(FIRST, "timeout"), (SECOND, "answered")]
    cache.clear()
