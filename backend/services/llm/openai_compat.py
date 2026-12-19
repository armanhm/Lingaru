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
from .tools import ToolCall, ToolSpec, dump_arguments, parse_arguments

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
        # One client for every request: its connection pool keeps TLS
        # connections open between calls. The timeout is set per request.
        self._client = httpx.Client(transport=transport, timeout=DEFAULT_TIMEOUT)

    def generate(
        self,
        messages: list[dict],
        system_prompt: str,
        *,
        timeout: float | None = None,
        json: bool = False,
    ) -> LLMResponse:
        body = {
            "model": self.model,
            "messages": [{"role": "system", "content": system_prompt}, *messages],
        }
        if json and _says_json(body["messages"]):
            # JSON mode: the reply is one valid JSON object. Without the word
            # "json" in a message, Groq refuses the request (400), so a prompt
            # that does not say it is sent without JSON mode.
            body["response_format"] = {"type": "json_object"}
        message, usage = self._read(self._post(body, _timeout(timeout)))
        try:
            content = message["content"]
        except (KeyError, TypeError) as exc:
            raise ProviderFailed(f"{self.name} {self.model} sent an unreadable reply") from exc
        return self._response(content, usage)

    def generate_with_tools(
        self,
        messages: list[dict],
        system_prompt: str,
        tools: list[ToolSpec],
        *,
        timeout: float | None = None,
    ) -> LLMResponse:
        """Function calling through the OpenAI `tools` field.

        Calls from any provider go back as `tool_calls` with their ids kept.
        """
        body = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": system_prompt},
                *(_wire_message(message) for message in messages),
            ],
        }
        if tools:
            body["tools"] = [
                {
                    "type": "function",
                    "function": {
                        "name": tool.name,
                        "description": tool.description,
                        "parameters": tool.parameters,
                    },
                }
                for tool in tools
            ]
        message, usage = self._read(self._post(body, _timeout(timeout)))
        try:
            content = message.get("content") or ""
            calls = tuple(
                ToolCall(
                    id=call["id"],
                    name=call["function"]["name"],
                    arguments=parse_arguments(call["function"].get("arguments")),
                    provider=self.name,
                )
                for call in message.get("tool_calls") or ()
            )
        except (KeyError, TypeError, AttributeError) as exc:
            raise ProviderFailed(f"{self.name} {self.model} sent an unreadable reply") from exc
        return self._response(content, usage, calls)

    def _read(self, response: httpx.Response) -> tuple[dict, dict]:
        """The reply's first message and its usage, or ProviderFailed."""
        try:
            data = response.json()
            message = data["choices"][0]["message"]
            usage = data.get("usage") or {}
            if not isinstance(message, dict) or not isinstance(usage, dict):
                raise TypeError("unexpected reply shape")
        except (ValueError, KeyError, IndexError, TypeError, AttributeError) as exc:
            raise ProviderFailed(f"{self.name} {self.model} sent an unreadable reply") from exc
        return message, usage

    def _response(
        self, content: str, usage: dict, tool_calls: tuple[ToolCall, ...] = ()
    ) -> LLMResponse:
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
            tool_calls=tool_calls,
        )

    def _post(self, body: dict, timeout: float) -> httpx.Response:
        """Send the request; every failure comes back as a typed ProviderError."""
        label = f"{self.name} {self.model}"
        try:
            response = self._client.post(
                f"{self.base_url}/chat/completions",
                json=body,
                headers={"Authorization": f"Bearer {self.api_key}"},
                timeout=timeout,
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


def _says_json(messages: list[dict]) -> bool:
    """Some message's text holds the word "json", in any case."""
    return any(
        isinstance(message.get("content"), str) and "json" in message["content"].lower()
        for message in messages
    )


def _count(value) -> int:
    return value if isinstance(value, int) else 0


def _timeout(timeout: float | None) -> float:
    return DEFAULT_TIMEOUT if timeout is None else timeout


def _wire_message(message: dict) -> dict:
    """A neutral message in the OpenAI chat format."""
    if message["role"] == "tool":
        return {
            "role": "tool",
            "tool_call_id": message["tool_call_id"],
            "content": message["content"],
        }
    wire = {"role": message["role"], "content": message["content"]}
    if message.get("tool_calls"):
        wire["tool_calls"] = [
            {
                "id": call.id,
                "type": "function",
                "function": {"name": call.name, "arguments": dump_arguments(call.arguments)},
            }
            for call in message["tool_calls"]
        ]
    return wire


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
