"""Model catalog for the free-tier AI pool, read from Django settings."""

import logging
from dataclasses import dataclass, fields
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.conf import settings

logger = logging.getLogger(__name__)

JOBS = ("light", "writing", "chat", "vision")


@dataclass(frozen=True)
class ModelSpec:
    id: str
    provider: str  # "gemini" | "openai_compat"
    model: str
    rpm: int | None
    tpm: int | None
    rpd: int | None
    day_zone: str
    system_prompt: bool = True
    vision: bool = False
    base_url: str = ""
    key_setting: str = ""


_FIELDS = {f.name for f in fields(ModelSpec)}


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
    for raw in settings.AI_POOL_MODELS:
        data = {k: v for k, v in raw.items() if k in _FIELDS}
        if overrides.get(data.get("id")):
            data["model"] = overrides[data["id"]]
        spec = ModelSpec(**data)
        if not api_key(spec):
            logger.warning("AI pool: model %s dropped, no API key set", spec.id)
            continue
        result[spec.id] = spec
    return result


def job_models(job: str) -> list[ModelSpec]:
    if job not in settings.AI_POOL_JOBS:
        raise ValueError(f"Unknown AI job: {job!r}")
    models = enabled_models()
    specs: list[ModelSpec] = []
    for model_id in settings.AI_POOL_JOBS[job]:
        spec = models.get(model_id)
        if spec is None:
            logger.warning("AI pool: job %s skips unknown or disabled model %s", job, model_id)
            continue
        specs.append(spec)
    return specs


def day_key(spec: ModelSpec, now: datetime) -> str:
    return now.astimezone(ZoneInfo(spec.day_zone)).date().isoformat()


def next_day_start(spec: ModelSpec, now: datetime) -> datetime:
    zone = ZoneInfo(spec.day_zone)
    tomorrow = now.astimezone(zone).date() + timedelta(days=1)
    return datetime.combine(tomorrow, time.min, tzinfo=zone)
