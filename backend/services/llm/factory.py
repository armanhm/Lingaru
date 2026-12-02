from collections.abc import Callable
from typing import TYPE_CHECKING

from .base import BaseProvider
from .catalog import ModelSpec, api_key
from .gemini import GeminiProvider
from .openai_compat import OpenAICompatibleProvider

if TYPE_CHECKING:
    from .pool import AIPool


def build_provider(spec: ModelSpec) -> BaseProvider:
    """The provider client for one pool model, keyed from settings."""
    if spec.provider == "gemini":
        return GeminiProvider(api_key=api_key(spec), model=spec.model)
    return OpenAICompatibleProvider(
        api_key=api_key(spec),
        model=spec.model,
        base_url=spec.base_url,
        name=spec.id.split("-", 1)[0],
    )


def create_llm_router(
    job: str = "chat",
    priority: str = "live",
    check: Callable[[str], bool] | None = None,
) -> "AIPool":
    """The AI pool for one job. No job means chat, live (what callers did before).

    Raises RuntimeError when the job has no model with a key.
    """
    # Imported here: pool.py imports build_provider from this module.
    from .pool import AIPool

    pool = AIPool(job, priority, check)
    if not pool.models:
        raise RuntimeError("No LLM API keys configured. Set GEMINI_API_KEY or GROQ_API_KEY.")
    return pool
