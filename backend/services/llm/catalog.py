"""Model catalog for the free-tier AI pool, read from Django settings."""

import logging
from dataclasses import dataclass, fields, replace
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.conf import settings

logger = logging.getLogger(__name__)

JOBS = ("light", "writing", "chat", "vision", "tools", "memory")
# Jobs that use only models with a real system prompt. The default lists
# already keep Gemma out of writing; this keeps an override from adding it.
SYSTEM_PROMPT_JOBS = ("writing",)


@dataclass(frozen=True)
class ModelSpec:
    id: str
    provider: str  # "gemini" | "openai_compat"
    model: str
    rpm: int | None = None
    tpm: int | None = None
    rpd: int | None = None
    day_zone: str = "UTC"
    system_prompt: bool = True
    vision: bool = False
    tools: bool = False
    base_url: str = ""
    key_setting: str = ""


_FIELDS = {f.name for f in fields(ModelSpec)}
_PROVIDERS = ("gemini", "openai_compat")
_warned: set[str] = set()


def _warn_once(key: str, message: str, *args) -> None:
    if key not in _warned:
        _warned.add(key)
        logger.warning(message, *args)


def _build_spec(raw, position: int) -> ModelSpec | None:
    label = raw.get("id") if isinstance(raw, dict) else None
    label = label if isinstance(label, str) and label else f"#{position}"
    try:
        if not isinstance(raw, dict):
            raise ValueError("not an object")
        spec = ModelSpec(**{k: v for k, v in raw.items() if k in _FIELDS})
        if not (isinstance(spec.id, str) and isinstance(spec.model, str)):
            raise ValueError("id and model must be strings")
        if spec.provider not in _PROVIDERS:
            raise ValueError("unknown provider")
        for name in ("rpm", "tpm", "rpd"):
            value = getattr(spec, name)
            if value is not None and (isinstance(value, bool) or not isinstance(value, int)):
                raise ValueError(f"{name} must be a number")
        for name in ("base_url", "key_setting"):
            if not isinstance(getattr(spec, name), str):
                raise ValueError(f"{name} must be a string")
        ZoneInfo(spec.day_zone)
    except (TypeError, ValueError, KeyError, OSError) as exc:
        _warn_once(f"bad:{label}", "AI pool: model %s skipped, bad entry (%s)", label, exc)
        return None
    return spec


def _key_setting(spec: ModelSpec) -> str:
    return "GEMINI_API_KEY" if spec.provider == "gemini" else spec.key_setting


def api_key(spec: ModelSpec) -> str:
    name = _key_setting(spec)
    return getattr(settings, name, "") if name else ""


def enabled_models() -> dict[str, ModelSpec]:
    overrides = {
        "gemini-3.1-flash-lite": getattr(settings, "GEMINI_MODEL", ""),
        "groq-gpt-oss-120b": getattr(settings, "GROQ_MODEL", ""),
    }
    result: dict[str, ModelSpec] = {}
    for position, raw in enumerate(settings.AI_POOL_MODELS):
        spec = _build_spec(raw, position)
        if spec is None:
            continue
        if overrides.get(spec.id):
            spec = replace(spec, model=overrides[spec.id])
            if spec.provider == "gemini" and spec.model.startswith("gemma-"):
                # Gemma on the Gemini API takes no system prompt and no image.
                spec = replace(spec, system_prompt=False, vision=False)
        if not api_key(spec):
            _warn_once(f"nokey:{spec.id}", "AI pool: model %s dropped, no API key set", spec.id)
            continue
        result[spec.id] = spec
    return result


def job_models(job: str) -> list[ModelSpec]:
    """The job's enabled models in order. A bad job list warns, never raises."""
    if job not in JOBS:
        raise ValueError(f"Unknown AI job: {job!r}")
    jobs = settings.AI_POOL_JOBS
    listed = jobs.get(job) if isinstance(jobs, dict) else None
    if not isinstance(listed, list):
        _warn_once(f"nojob:{job}", "AI pool: job %s has no model list, so no model", job)
        return []
    models = enabled_models()
    specs: list[ModelSpec] = []
    for model_id in listed:
        spec = models.get(model_id) if isinstance(model_id, str) else None
        if spec is None:
            _warn_once(
                f"skip:{job}:{model_id!r}",
                "AI pool: job %s skips unknown or disabled model %s",
                job,
                model_id,
            )
            continue
        if job in SYSTEM_PROMPT_JOBS and not spec.system_prompt:
            _warn_once(
                f"nosystem:{job}:{model_id}",
                "AI pool: job %s skips model %s, it takes no system prompt",
                job,
                model_id,
            )
            continue
        specs.append(spec)
    return specs


def day_key(spec: ModelSpec, now: datetime) -> str:
    return now.astimezone(ZoneInfo(spec.day_zone)).date().isoformat()


def next_day_start(spec: ModelSpec, now: datetime) -> datetime:
    zone = ZoneInfo(spec.day_zone)
    tomorrow = now.astimezone(zone).date() + timedelta(days=1)
    return datetime.combine(tomorrow, time.min, tzinfo=zone)
