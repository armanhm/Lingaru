"""Chat provider for any OpenAI-compatible API (Groq, OpenRouter and the like)."""

import logging
import re

import httpx

from .base import BaseProvider, LLMResponse
from .errors import (
    AccessDenied,
    ProviderFailed,
    ProviderTimeout,
    ProviderUnreachable,
    QuotaExceeded,
    RequestRejected,
)

logger = logging.getLogger(__name__)

# Used when the caller gives no timeout; httpx's own default (5 s) is too
# short for a model reply.
DEFAULT_TIMEOUT = 60.0

# Groq names the limit as "(RPD)" or "(TPD)": matched as written, so an
# organization id that happens to hold "rpd" does not read as a day limit.
_DAY_QUOTA = re.compile(r"(?i:per day|daily)|\((?:RPD|TPD)\)")
_MINUTE_QUOTA = re.compile(r"(?i:per minute)|\((?:RPM|TPM)\)")


class OpenAICompatibleProvider(BaseProvider):
    """POSTs to {base_url}/chat/completions. Text only, no vision."""

    def __init__(
        self,
        api_key: str,
        model: str,
        *,
        base_url: str,
        name: str,
        transport: httpx.BaseTransport | None = None,
    ):
        super().__init__(api_key, model)
        self.base_url = base_url.rstrip("/")
        self.name = name
        self._transport = transport

    def generate(
        self,
        messages: list[dict],
        system_prompt: str,
        *,
        timeout: float | None = None,
    ) -> LLMResponse:
        body = {
            "model": self.model,
            "messages": [{"role": "system", "content": system_prompt}, *messages],
        }
        response = self._post(body, DEFAULT_TIMEOUT if timeout is None else timeout)

        try:
            data = response.json()
            content = data["choices"][0]["message"]["content"]
            usage = data.get("usage") or {}
        except (ValueError, KeyError, IndexError, TypeError, AttributeError) as exc:
            raise ProviderFailed(f"{self.name} {self.model} sent an unreadable reply") from exc

        input_tokens = _count(usage.get("prompt_tokens"))
        output_tokens = _count(usage.get("completion_tokens"))
        tokens_used = _count(usage.get("total_tokens")) or input_tokens + output_tokens

        logger.info("%s response: model=%s, tokens=%d", self.name, self.model, tokens_used)

        return LLMResponse(
            content=content,
            provider=self.name,
            tokens_used=tokens_used,
            model=self.model,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
        )

    def _post(self, body: dict, timeout: float) -> httpx.Response:
        """Send the request; every failure comes back as a typed ProviderError."""
        label = f"{self.name} {self.model}"
        try:
            with httpx.Client(transport=self._transport, timeout=timeout) as client:
                response = client.post(
                    f"{self.base_url}/chat/completions",
                    json=body,
                    headers={"Authorization": f"Bearer {self.api_key}"},
                )
        except httpx.TimeoutException as exc:
            raise ProviderTimeout(f"{label} timed out") from exc
        except httpx.ConnectError as exc:
            raise ProviderUnreachable(f"{label} unreachable") from exc
        except httpx.HTTPError as exc:
            raise ProviderFailed(f"{label} request failed") from exc

        if response.status_code == 429:
            raise QuotaExceeded(
                f"{label} quota exceeded",
                scope=_quota_scope(response.text),
                retry_after=_retry_after(response.headers.get("retry-after")),
            )
        if response.status_code == 400:
            raise RequestRejected(f"{label} returned 400")
        if response.status_code in (401, 403, 404):
            raise AccessDenied(f"{label} returned {response.status_code}")
        if response.status_code >= 400:
            raise ProviderFailed(f"{label} returned {response.status_code}")
        return response


def _count(value) -> int:
    return value if isinstance(value, int) else 0


def _quota_scope(body: str) -> str | None:
    if _DAY_QUOTA.search(body):
        return "day"
    if _MINUTE_QUOTA.search(body):
        return "minute"
    return None


def _retry_after(value: str | None) -> float | None:
    """Seconds from a retry-after header; None when absent or not a number."""
    if value is None:
        return None
    try:
        return float(value)
    except ValueError:
        return None
