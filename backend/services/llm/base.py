from abc import ABC, abstractmethod
from dataclasses import dataclass

from .tools import ToolCall, ToolSpec


@dataclass
class LLMResponse:
    content: str
    provider: str
    tokens_used: int
    model: str = ""
    input_tokens: int = 0
    output_tokens: int = 0
    tool_calls: tuple[ToolCall, ...] = ()


class BaseProvider(ABC):
    def __init__(self, api_key: str, model: str):
        self.api_key = api_key
        self.model = model

    @abstractmethod
    def generate(
        self,
        messages: list[dict],
        system_prompt: str,
        *,
        timeout: float | None = None,
        json: bool = False,
    ) -> LLMResponse:
        """Generate a response from the LLM.

        Args:
            messages: List of {"role": "user"|"assistant", "content": "..."} dicts.
            system_prompt: System instruction for the model.
            timeout: Seconds to wait for the provider; None uses the provider default.
            json: Ask for the provider's native JSON output (a JSON object) when it
                has one; a provider or model without it ignores the flag. The
                prompt must still ask for JSON. Read the reply with
                services.llm.json_reply.

        Returns:
            LLMResponse with the generated content, provider name, and token usage.

        Raises:
            services.llm.errors.ProviderError (a subclass) when no reply came back.
        """

    def generate_with_image(
        self,
        messages: list[dict],
        image_data: bytes,
        image_mime_type: str,
        system_prompt: str,
        *,
        timeout: float | None = None,
    ) -> LLMResponse:
        """Generate a response from the LLM given an image + text.

        Default implementation raises NotImplementedError.
        Providers that support vision (e.g. Gemini) override this.

        Args:
            messages: List of {"role": "user"|"assistant", "content": "..."} dicts.
            image_data: Raw image bytes (JPEG, PNG, etc.).
            image_mime_type: MIME type of the image (e.g. "image/jpeg").
            system_prompt: System instruction for the model.
            timeout: Seconds to wait for the provider; None uses the provider default.

        Returns:
            LLMResponse with the generated content, provider name, and token usage.
        """
        raise NotImplementedError(f"{self.__class__.__name__} does not support vision/image input.")

    def generate_with_tools(
        self,
        messages: list[dict],
        system_prompt: str,
        tools: list[ToolSpec],
        *,
        timeout: float | None = None,
    ) -> LLMResponse:
        """Generate a reply that may call tools (see services.llm.tools).

        Args:
            messages: The neutral messages: text turns, assistant turns with
                "tool_calls", and "tool" result turns.
            system_prompt: System instruction for the model.
            tools: The tools the model may call. An empty list means "answer
                without tools": no tool declarations are sent.
            timeout: Seconds to wait for the provider; None uses the provider default.

        Returns:
            LLMResponse whose tool_calls holds the calls the model asked for,
            or is empty when the model answered in text.

        Raises:
            services.llm.errors.ProviderError (a subclass) when no reply came back.
        """
        raise NotImplementedError(f"{self.__class__.__name__} does not support tool calling.")
