"""The free-tier AI pool: each request goes to a model picked by job, room
left, health and priority (spec 5.3, 5.4).

Skipping a model is free; each request sent counts toward AI_POOL_MAX_SENDS.
Every send is logged as one AICall row, never with prompt or reply text.
"""

import json
import logging
import time
from collections.abc import Callable
from dataclasses import asdict, replace
from datetime import UTC, datetime, timedelta

from django.conf import settings
from django.utils import timezone

from apps.aipool.calls import record_call

from . import quota
from .base import BaseProvider, LLMResponse
from .catalog import ModelSpec, job_models, next_day_start
from .clean import EM_DASH_RULE, strip_em_dashes
from .errors import (
    AccessDenied,
    ProviderFailed,
    ProviderTimeout,
    ProviderUnreachable,
    QuotaExceeded,
    RequestRejected,
)
from .factory import shared_provider
from .tools import ToolSpec

logger = logging.getLogger(__name__)

PRIORITIES = ("live", "background")
FAILURE_PARK = timedelta(minutes=3)
UNCLEAR_QUOTA_PARK = timedelta(seconds=60)
UNCLEAR_QUOTA_LIMIT = 3
MIN_SEND_SECONDS = 3  # a live send needs this much of the deadline left to start

# (provider, messages, system prompt, timeout) -> reply
Send = Callable[[BaseProvider, list[dict], str, float], LLMResponse]


class PoolExhausted(RuntimeError):
    """No model in the job's list gave a usable answer."""

    def __init__(self, job: str):
        super().__init__(f"No AI model could answer the {job} job")
        self.job = job


class AIPool:
    """Has the two methods callers used on the old router."""

    def __init__(
        self,
        job: str,
        priority: str = "live",
        check: Callable[[str], bool] | None = None,
        *,
        in_request: bool | None = None,
        deadline: float | None = None,
        clock: Callable[[], datetime] = timezone.now,
        monotonic: Callable[[], float] = time.monotonic,
        provider_for: Callable[[ModelSpec], BaseProvider] = shared_provider,
    ):
        if priority not in PRIORITIES:
            raise ValueError(f"Unknown AI priority: {priority!r}")
        self.job = job
        self.priority = priority
        self.check = check
        # Someone waits on this HTTP request: the live deadline, the short
        # per-send cap and the job's in-request list. Priority only decides the
        # share of the daily quota.
        self.in_request = priority == "live" if in_request is None else in_request
        if deadline is not None and not self.in_request:
            raise ValueError("A deadline is only for a call inside a request")
        # Seconds for the whole call, all sends together; None: the live deadline.
        self.deadline = deadline
        self.models = job_models(job, in_request=self.in_request)
        self._clock = clock
        self._monotonic = monotonic
        self._provider_for = provider_for
        self._providers: dict[str, BaseProvider] = {}

    def generate(
        self, messages: list[dict], system_prompt: str, *, json: bool = False
    ) -> LLMResponse:
        """A text reply. json=True asks each model for native JSON output (an
        object) where it has it; the prompt must still ask for JSON."""

        def send(provider, msgs, system, timeout):
            return provider.generate(msgs, system, timeout=timeout, json=json)

        return self._run(messages, system_prompt, send, needs_image=False, needs_tools=False)

    def generate_with_image(
        self,
        messages: list[dict],
        image_data: bytes,
        image_mime_type: str,
        system_prompt: str,
    ) -> LLMResponse:
        def send(provider, msgs, system, timeout):
            return provider.generate_with_image(
                msgs, image_data, image_mime_type, system, timeout=timeout
            )

        return self._run(messages, system_prompt, send, needs_image=True, needs_tools=False)

    def generate_with_tools(
        self, messages: list[dict], system_prompt: str, tools: list[ToolSpec]
    ) -> LLMResponse:
        """A reply that is either final text or one or more tool calls."""

        def send(provider, msgs, system, timeout):
            return provider.generate_with_tools(msgs, system, tools, timeout=timeout)

        return self._run(messages, system_prompt, send, needs_image=False, needs_tools=True)

    def _run(
        self,
        messages: list[dict],
        system_prompt: str,
        send: Send,
        *,
        needs_image: bool,
        needs_tools: bool,
    ) -> LLMResponse:
        system = f"{system_prompt}\n\n{EM_DASH_RULE}" if system_prompt else EM_DASH_RULE
        tokens = _estimate_tokens(system, messages)
        started = self._monotonic()
        sends = 0
        for spec in self._order(self._clock()):
            if sends >= settings.AI_POOL_MAX_SENDS:
                break
            now = self._clock()
            if (needs_image and not spec.vision) or (needs_tools and not spec.tools):
                continue
            if quota.parked(spec, now) or not quota.fits(spec, tokens):
                continue
            timeout = self._timeout(started)
            if timeout is None:
                break
            if not quota.try_reserve(spec, tokens=tokens, priority=self.priority, now=now):
                continue
            sends += 1
            clipped = timeout < self._full_timeout()
            reply = self._send(spec, send, messages, system, tokens, timeout, clipped, now)
            if reply is not None:
                return reply
        raise PoolExhausted(self.job)

    def _order(self, now: datetime) -> list[ModelSpec]:
        """The job's list, with models demoted for this job moved to the end."""
        demoted = [spec for spec in self.models if quota.demoted(spec, self.job, now)]
        return [spec for spec in self.models if spec not in demoted] + demoted

    def _full_timeout(self) -> float:
        if self.in_request:
            return settings.AI_POOL_TIMEOUT_LIVE
        return settings.AI_POOL_TIMEOUT_BACKGROUND

    def _timeout(self, started: float) -> float | None:
        """Seconds for the next send; None when a request is out of time.

        In a request the deadline may cut the send short; under
        MIN_SEND_SECONDS left, no send starts.
        """
        if not self.in_request:
            return self._full_timeout()
        deadline = self.deadline
        if deadline is None:
            deadline = settings.AI_POOL_LIVE_DEADLINE_SECONDS
        left = deadline - (self._monotonic() - started)
        if left < MIN_SEND_SECONDS:
            return None
        return min(self._full_timeout(), left)

    def _send(
        self,
        spec: ModelSpec,
        send: Send,
        messages: list[dict],
        system: str,
        tokens: int,
        timeout: float,
        clipped: bool,
        reserved_at: datetime,
    ) -> LLMResponse | None:
        """One request to one model. The reply, or None to try the next model.

        A timeout on a send the deadline cut short does not park the model:
        the deadline, not the model, ran out.
        """
        if not spec.system_prompt:
            messages, system = _fold_system(messages, system), ""
        started = self._monotonic()
        try:
            response = send(self._provider(spec), messages, system, timeout)
        except QuotaExceeded as exc:
            self._park_for_quota(spec, exc.scope)
            return self._failed(spec, "quota", started)
        except ProviderTimeout:
            if not clipped:
                self._park(spec, FAILURE_PARK, "timeout")
            return self._failed(spec, "timeout", started)
        except ProviderUnreachable:
            quota.release(spec, tokens=tokens, now=reserved_at)
            self._park(spec, FAILURE_PARK, "unreachable")
            return self._failed(spec, "error", started)
        except RequestRejected:  # this request was bad; the model is fine
            # A 400 is about this request, not the model's room: give the
            # reservation back. A 5xx below stays counted (it may have run).
            quota.release(spec, tokens=tokens, now=reserved_at)
            return self._failed(spec, "error", started)
        except AccessDenied:  # key or model refused: no use before tomorrow
            quota.park(spec, until=next_day_start(spec, self._clock()), reason="refused")
            return self._failed(spec, "error", started)
        except ProviderFailed:
            self._park(spec, FAILURE_PARK, "error")
            return self._failed(spec, "error", started)
        except Exception as exc:  # a provider bug must not crash the learner's request
            # The type only: a traceback can carry prompt or reply text.
            logger.error("AI pool: %s raised %s", spec.id, type(exc).__name__)
            self._park(spec, FAILURE_PARK, "error")
            return self._failed(spec, "error", started)

        if response.input_tokens:
            quota.settle(spec, estimated=tokens, actual=response.input_tokens, now=reserved_at)
        quota.note_success(spec)
        content = strip_em_dashes(response.content or "")
        # A reply that calls tools is not final text: no blank or check test.
        answered = bool(response.tool_calls) or (
            bool(content.strip()) and self._passes_check(content)
        )
        if not answered:
            logger.warning("AI pool: %s sent bad output for job %s", spec.id, self.job)
            if quota.note_bad_output(spec, self.job, self._clock()):
                logger.warning("AI pool: %s moves to the end of job %s today", spec.id, self.job)
        self._record(
            spec,
            "answered" if answered else "bad_output",
            started,
            input_tokens=response.input_tokens,
            output_tokens=response.output_tokens,
        )
        return replace(response, content=content, model=spec.id) if answered else None

    def _provider(self, spec: ModelSpec) -> BaseProvider:
        if spec.id not in self._providers:
            self._providers[spec.id] = self._provider_for(spec)
        return self._providers[spec.id]

    def _passes_check(self, content: str) -> bool:
        if self.check is None:
            return True
        try:
            return bool(self.check(content))
        except Exception:  # a check that cannot read the reply rejects it
            return False

    def _park_for_quota(self, spec: ModelSpec, scope: str | None) -> None:
        now = self._clock()
        if scope == "minute":
            minute = now.astimezone(UTC).replace(second=0, microsecond=0)
            quota.park(spec, until=minute + timedelta(minutes=1), reason="minute limit")
        elif scope == "day":
            quota.park(spec, until=next_day_start(spec, now), reason="day limit")
        elif quota.note_unclear_quota(spec, now) >= UNCLEAR_QUOTA_LIMIT:
            quota.park(spec, until=next_day_start(spec, now), reason="rate limit, 3 in a row")
        else:
            quota.park(spec, until=now + UNCLEAR_QUOTA_PARK, reason="rate limit")

    def _park(self, spec: ModelSpec, period: timedelta, reason: str) -> None:
        quota.park(spec, until=self._clock() + period, reason=reason)

    def _failed(self, spec: ModelSpec, outcome: str, started: float) -> None:
        logger.warning("AI pool: %s ended in %s for job %s", spec.id, outcome, self.job)
        self._record(spec, outcome, started)
        return None

    def _record(
        self,
        spec: ModelSpec,
        outcome: str,
        started: float,
        *,
        input_tokens: int = 0,
        output_tokens: int = 0,
    ) -> None:
        record_call(
            job=self.job,
            priority=self.priority,
            model_id=spec.id,
            outcome=outcome,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            duration_ms=max(0, int((self._monotonic() - started) * 1000)),
        )


def _estimate_tokens(system: str, messages: list[dict]) -> int:
    chars = len(system)
    for message in messages:
        chars += len(str(message.get("content", "")))
        for call in message.get("tool_calls") or ():
            chars += len(json.dumps(asdict(call), ensure_ascii=False, default=str))
    return chars // 4


def _fold_system(messages: list[dict], system: str) -> list[dict]:
    """For a model with no system prompt: the system text opens the first user message."""
    folded = [dict(message) for message in messages]
    for message in folded:
        if message.get("role") == "user":
            message["content"] = f"{system}\n\n{message.get('content', '')}"
            return folded
    return [{"role": "user", "content": system}, *folded]
