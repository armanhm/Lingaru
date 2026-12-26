import base64
import binascii
import logging
import math

import httpx
from google import genai
from google.genai import errors as genai_errors
from google.genai import types

from .base import BaseProvider, LLMResponse
from .errors import (
    AccessDenied,
    ProviderFailed,
    ProviderTimeout,
    ProviderUnreachable,
    QuotaExceeded,
    RequestRejected,
)
from .tools import ToolCall, ToolSpec, dump_arguments

PROVIDER = "gemini"
# Gemma on the Gemini API has no JSON mode (response_mime_type): it is not asked.
GEMMA_PREFIX = "gemma-"
# The Gemini API answers 400 to a request whose own deadline is shorter.
MIN_SERVER_DEADLINE_SECONDS = 10

logger = logging.getLogger(__name__)


class GeminiProvider(BaseProvider):
    """Google Gemini LLM provider."""

    def __init__(self, api_key: str, model: str):
        super().__init__(api_key, model)
        self._client = genai.Client(api_key=api_key)

    def generate(
        self,
        messages: list[dict],
        system_prompt: str,
        *,
        timeout: float | None = None,
        json: bool = False,
    ) -> LLMResponse:
        contents = _text_contents(messages)
        json_mode = json and not self.model.startswith(GEMMA_PREFIX)
        response = self._send(contents, system_prompt, timeout, json_mode=json_mode)
        return self._reply(response, "Gemini response")

    def generate_with_image(
        self,
        messages: list[dict],
        image_data: bytes,
        image_mime_type: str,
        system_prompt: str,
        *,
        timeout: float | None = None,
    ) -> LLMResponse:
        """Generate a response from Gemini given an image and optional text.

        Uses Gemini's native multimodal input: sends the image as an inline
        blob. The last message is the one the picture belongs to, and its text
        may be empty; the ones before it go along as text.
        """
        # The last content: image first, then the latest user text
        image_part = types.Part(inline_data=types.Blob(mime_type=image_mime_type, data=image_data))

        user_text = messages[-1].get("content", "") if messages else ""
        parts = [image_part]
        if user_text:
            parts.append(types.Part(text=user_text))

        contents = _text_contents(messages[:-1])
        contents.append(types.Content(role="user", parts=parts))
        response = self._send(contents, system_prompt, timeout)
        return self._reply(response, "Gemini vision response")

    def generate_with_tools(
        self,
        messages: list[dict],
        system_prompt: str,
        tools: list[ToolSpec],
        *,
        timeout: float | None = None,
    ) -> LLMResponse:
        """Function calling: the neutral messages become Gemini parts.

        Calls Gemini made itself go back as function_call parts with their
        thought signature; calls another provider made are folded into text.
        """
        declarations = None
        if tools:
            declarations = [
                types.Tool(
                    function_declarations=[
                        types.FunctionDeclaration(
                            name=tool.name,
                            description=tool.description,
                            parameters_json_schema=tool.parameters,
                        )
                        for tool in tools
                    ]
                )
            ]
        response = self._send(_tool_contents(messages), system_prompt, timeout, tools=declarations)

        parts = _reply_parts(response)
        text = "".join(part.text for part in parts if part.text and not part.thought)
        calls = tuple(
            _tool_call(part, index)
            for index, part in enumerate(p for p in parts if p.function_call is not None)
        )
        return self._reply(response, "Gemini tools response", content=text, tool_calls=calls)

    def _send(
        self,
        contents,
        system_prompt: str,
        timeout: float | None,
        *,
        tools=None,
        json_mode: bool = False,
    ):
        """One generate_content call, with SDK and network errors made typed."""
        config = types.GenerateContentConfig(
            system_instruction=system_prompt or None,
            http_options=http_options(timeout),
            tools=tools,
            # The declarations carry no Python code: the caller runs the calls.
            automatic_function_calling=(
                types.AutomaticFunctionCallingConfig(disable=True) if tools else None
            ),
            response_mime_type="application/json" if json_mode else None,
        )
        try:
            return self._client.models.generate_content(
                model=self.model,
                contents=contents,
                config=config,
            )
        except genai_errors.ClientError as exc:
            if exc.code == 429:
                raise QuotaExceeded(
                    f"gemini {self.model} quota exceeded",
                    scope=quota_scope(exc.details),
                ) from exc
            if exc.code == 400 and "API_KEY_INVALID" in field_values(exc.details, "reason"):
                # Gemini answers a bad or expired key with a 400.
                raise AccessDenied(f"gemini {self.model} key refused") from exc
            if exc.code == 400:
                raise RequestRejected(f"gemini {self.model} returned 400") from exc
            if exc.code in (401, 403, 404):
                raise AccessDenied(f"gemini {self.model} returned {exc.code}") from exc
            raise ProviderFailed(f"gemini {self.model} returned {exc.code}") from exc
        except genai_errors.APIError as exc:
            raise ProviderFailed(f"gemini {self.model} returned {exc.code}") from exc
        except httpx.TimeoutException as exc:
            raise ProviderTimeout(f"gemini {self.model} timed out") from exc
        except httpx.ConnectError as exc:
            raise ProviderUnreachable(f"gemini {self.model} unreachable") from exc
        except httpx.HTTPError as exc:
            raise ProviderFailed(f"gemini {self.model} request failed") from exc

    def _reply(
        self,
        response,
        log_label: str,
        *,
        content: str | None = None,
        tool_calls: tuple[ToolCall, ...] = (),
    ) -> LLMResponse:
        usage = getattr(response, "usage_metadata", None)
        tokens_used = _count(getattr(usage, "total_token_count", 0))
        input_tokens = _count(getattr(usage, "prompt_token_count", 0))
        output_tokens = _count(getattr(usage, "candidates_token_count", 0))

        logger.info("%s: model=%s, tokens=%d", log_label, self.model, tokens_used)

        return LLMResponse(
            content=response.text if content is None else content,
            provider=PROVIDER,
            tokens_used=tokens_used,
            model=self.model,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            tool_calls=tool_calls,
        )


def http_options(timeout: float | None) -> types.HttpOptions | None:
    """We give up after `timeout` seconds; the server's own deadline may be later.

    From the timeout alone the SDK would also set the server's deadline
    (X-Server-Timeout), and the API refuses a short one. The SDK keeps a
    header that is already there.
    """
    if timeout is None:
        return None
    server_deadline = max(MIN_SERVER_DEADLINE_SECONDS, math.ceil(timeout))
    return types.HttpOptions(
        timeout=int(timeout * 1000),  # in milliseconds
        headers={"X-Server-Timeout": str(server_deadline)},
    )


def _reply_parts(response) -> list:
    """The parts of the first candidate; empty when the reply has none."""
    candidates = getattr(response, "candidates", None) or []
    content = candidates[0].content if candidates else None
    return list(getattr(content, "parts", None) or [])


def _text_contents(messages: list[dict]) -> list[types.Content]:
    """Plain {role, content} messages as Gemini contents."""
    return [
        types.Content(
            role="user" if message["role"] == "user" else "model",
            parts=[types.Part(text=message["content"])],
        )
        for message in messages
    ]


def _tool_call(part, index: int) -> ToolCall:
    """A neutral ToolCall from a function_call part; the signature kept base64."""
    call = part.function_call
    provider_data = {}
    if part.thought_signature:
        signature = base64.b64encode(part.thought_signature).decode("ascii")
        provider_data["thought_signature"] = signature
    return ToolCall(
        id=call.id or f"call_{index}",
        name=call.name or "",
        arguments=dict(call.args or {}),
        provider=PROVIDER,
        provider_data=provider_data,
    )


def _tool_contents(messages: list[dict]) -> list[types.Content]:
    """The neutral messages as Gemini contents.

    Results of consecutive tool turns share one user content, as Gemini
    expects for parallel calls.
    """
    contents = []
    calls = {}
    after_result = False
    for message in messages:
        role = message["role"]
        if role == "tool":
            part = _result_part(message, calls.get(message["tool_call_id"]))
            if after_result:
                contents[-1].parts.append(part)
            else:
                contents.append(types.Content(role="user", parts=[part]))
            after_result = True
            continue
        after_result = False
        parts = []
        if message.get("content"):
            parts.append(types.Part(text=message["content"]))
        for call in message.get("tool_calls") or ():
            calls[call.id] = call
            parts.append(_call_part(call))
        role = "user" if role == "user" else "model"
        contents.append(types.Content(role=role, parts=parts or [types.Part(text="")]))
    return contents


def _call_part(call: ToolCall) -> types.Part:
    if call.provider != PROVIDER:
        return types.Part(text=f"Looked up: {call.name}({dump_arguments(call.arguments)})")
    return types.Part(
        function_call=types.FunctionCall(id=call.id, name=call.name, args=call.arguments),
        thought_signature=_signature(call),
    )


def _result_part(message: dict, call: ToolCall | None) -> types.Part:
    name = message.get("name") or (call.name if call else "")
    if call is None or call.provider != PROVIDER:
        return types.Part(text=f"Result of {name}: {message['content']}")
    return types.Part(
        function_response=types.FunctionResponse(
            id=call.id, name=name, response={"output": message["content"]}
        )
    )


def _signature(call: ToolCall) -> bytes | None:
    encoded = call.provider_data.get("thought_signature")
    if not encoded:
        return None
    try:
        return base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError):
        return None


def _count(value) -> int:
    """A token count from the usage metadata; anything but an int counts 0."""
    return value if isinstance(value, int) else 0


def quota_scope(details) -> str | None:
    """Which limit a 429 names: "day", "minute", or None when it does not say."""
    quota_ids = field_values(details, "quotaId")
    if any("PerDay" in quota_id for quota_id in quota_ids):
        return "day"
    if any("PerMinute" in quota_id for quota_id in quota_ids):
        return "minute"
    return None


def field_values(node, field: str) -> list[str]:
    """Every string value of `field` anywhere in the error body."""
    if isinstance(node, dict):
        found = []
        for key, value in node.items():
            if key == field and isinstance(value, str):
                found.append(value)
            else:
                found.extend(field_values(value, field))
        return found
    if isinstance(node, list):
        return [value for item in node for value in field_values(item, field)]
    return []
