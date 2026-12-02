import logging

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
    ) -> LLMResponse:
        # Convert messages to Gemini's content format
        contents = []
        for msg in messages:
            role = "user" if msg["role"] == "user" else "model"
            contents.append(types.Content(role=role, parts=[types.Part(text=msg["content"])]))

        response = self._send(contents, system_prompt, timeout)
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
        blob alongside any user text.
        """
        # Build content parts: image first, then the latest user text
        image_part = types.Part(inline_data=types.Blob(mime_type=image_mime_type, data=image_data))

        user_text = messages[-1].get("content", "") if messages else ""
        parts = [image_part]
        if user_text:
            parts.append(types.Part(text=user_text))

        response = self._send([types.Content(role="user", parts=parts)], system_prompt, timeout)
        return self._reply(response, "Gemini vision response")

    def _send(self, contents, system_prompt: str, timeout: float | None):
        """One generate_content call, with SDK and network errors made typed."""
        http_options = None
        if timeout is not None:
            # HttpOptions.timeout is in milliseconds.
            http_options = types.HttpOptions(timeout=int(timeout * 1000))
        config = types.GenerateContentConfig(
            system_instruction=system_prompt or None,
            http_options=http_options,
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
                    scope=_quota_scope(exc.details),
                ) from exc
            if exc.code == 400 and "API_KEY_INVALID" in _field_values(exc.details, "reason"):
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

    def _reply(self, response, log_label: str) -> LLMResponse:
        usage = getattr(response, "usage_metadata", None)
        tokens_used = _count(getattr(usage, "total_token_count", 0))
        input_tokens = _count(getattr(usage, "prompt_token_count", 0))
        output_tokens = _count(getattr(usage, "candidates_token_count", 0))

        logger.info("%s: model=%s, tokens=%d", log_label, self.model, tokens_used)

        return LLMResponse(
            content=response.text,
            provider="gemini",
            tokens_used=tokens_used,
            model=self.model,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
        )


def _count(value) -> int:
    """A token count from the usage metadata; anything but an int counts 0."""
    return value if isinstance(value, int) else 0


def _quota_scope(details) -> str | None:
    """Which limit a 429 names: "day", "minute", or None when it does not say."""
    quota_ids = _field_values(details, "quotaId")
    if any("PerDay" in quota_id for quota_id in quota_ids):
        return "day"
    if any("PerMinute" in quota_id for quota_id in quota_ids):
        return "minute"
    return None


def _field_values(node, field: str) -> list[str]:
    """Every string value of `field` anywhere in the error body."""
    if isinstance(node, dict):
        found = []
        for key, value in node.items():
            if key == field and isinstance(value, str):
                found.append(value)
            else:
                found.extend(_field_values(value, field))
        return found
    if isinstance(node, list):
        return [value for item in node for value in _field_values(item, field)]
    return []
