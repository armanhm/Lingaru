import threading
from collections.abc import Callable
from typing import TYPE_CHECKING

from .base import BaseProvider
from .catalog import ModelSpec, api_key, enabled_models
from .gemini import GeminiProvider
from .openai_compat import OpenAICompatibleProvider

if TYPE_CHECKING:
    from .pool import AIPool

# apps.assistant Message.provider holds at most 10 characters.
PROVIDER_NAME_MAX = 10


def build_provider(spec: ModelSpec) -> BaseProvider:
    """A new provider client for one pool model, keyed from settings."""
    if spec.provider == "gemini":
        return GeminiProvider(api_key=api_key(spec), model=spec.model)
    return OpenAICompatibleProvider(
        api_key=api_key(spec),
        model=spec.model,
        base_url=spec.base_url,
        name=spec.id.split("-", 1)[0][:PROVIDER_NAME_MAX],
    )


# One provider per model and key for the whole process, so HTTP connections
# (and their TLS handshakes) are reused across requests. Both SDK clients
# behind them are safe to share between threads.
_shared: dict[tuple[ModelSpec, str], BaseProvider] = {}
_shared_lock = threading.Lock()


def shared_provider(spec: ModelSpec) -> BaseProvider:
    """The process-wide provider for a model; a changed key or entry builds a new one."""
    key = (spec, api_key(spec))
    with _shared_lock:
        provider = _shared.get(key)
        if provider is None:
            provider = _shared[key] = build_provider(spec)
    return provider


def clear_shared_providers() -> None:
    """Forget the shared providers (tests, or after a settings change)."""
    with _shared_lock:
        _shared.clear()


def create_llm_router(
    job: str = "chat",
    priority: str = "live",
    check: Callable[[str], bool] | None = None,
    *,
    in_request: bool | None = None,
    deadline: float | None = None,
) -> "AIPool":
    """The AI pool for one job. No job means chat, live (what callers did before).

    priority picks the share of each model's daily quota; in_request says
    whether someone waits on the HTTP request (live deadline, short
    sends, the job's in-request list).
    None means True for live and False for background. deadline: seconds for
    the whole call inside a request, when the live deadline is too long.

    Raises RuntimeError when the job has no model with a key.
    """
    # Imported here: pool.py imports build_provider from this module.
    from .pool import AIPool

    pool = AIPool(job, priority, check, in_request=in_request, deadline=deadline)
    if not pool.models:
        if enabled_models():
            raise RuntimeError(f"No AI model is enabled for the {job} job.")
        raise RuntimeError(
            "No LLM API keys configured. Set GEMINI_API_KEY, GROQ_API_KEY or OPENROUTER_API_KEY."
        )
    return pool
