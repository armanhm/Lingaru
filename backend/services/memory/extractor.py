"""Post-turn memory extractor. Detects 'remember X' intent in a chat
turn and persists a MemoryNote with source='assistant_detected'.

Runs SYNCHRONOUSLY in the chat request. A message with no memory intent
(see intent.py; English and French speakers only) returns at once: no AI
call, no query, no log row. Otherwise it adds one more AI call to the turn
and writes a MemoryExtractionLog audit row. Never raises.

Routing: the AI pool's light job at background priority, so this thin
classification call never takes a learner's room on a model. It holds back a
finished chat answer (in_request=True: fast models), so all its sends together
get AI_POOL_MEMORY_DEADLINE_SECONDS; out of time, the note is skipped.
"""

from __future__ import annotations

import logging
from datetime import timedelta

from django.conf import settings
from django.utils import timezone

from apps.memory.models import MAX_NOTE_CONTENT_LENGTH, MemoryExtractionLog, MemoryNote
from services.llm.factory import create_llm_router
from services.llm.json_reply import is_json_reply, parse_json_reply

from .intent import filters_native_language, has_memory_intent
from .prompts import EXTRACTOR_SYSTEM_PROMPT, build_extractor_user_message

logger = logging.getLogger(__name__)

DAILY_EXTRACTION_CAP = 3
VALID_CATEGORIES = {"goal", "preference", "background", "weakness", "other"}


def maybe_extract_note(
    *,
    user,
    user_message: str,
    assistant_response: str,
    message=None,
) -> MemoryNote | None:
    """Try to extract a memory-worthy fact from the just-finished turn.

    Returns the saved MemoryNote on success, None otherwise. A message
    without memory intent returns None and writes nothing. Any other call
    writes one MemoryExtractionLog row (extracted=True if a note was
    created, extracted=False otherwise with the failure reason in
    raw_output).

    Never raises.
    """
    # The prompt saves only explicit asks to remember: without one, the
    # model can only say no, so it is not asked (#87). The filter knows
    # English and French; a learner who thinks in another language may ask
    # in it, so every turn of theirs still goes to the model.
    filtered = filters_native_language(getattr(user, "native_language", ""))
    if filtered and not has_memory_intent(user_message):
        return None

    # Cap check next: do not even make the LLM call if we are over.
    cutoff = timezone.now() - timedelta(hours=24)
    recent_success_count = MemoryExtractionLog.objects.filter(
        user=user,
        extracted=True,
        created_at__gte=cutoff,
    ).count()
    if recent_success_count >= DAILY_EXTRACTION_CAP:
        MemoryExtractionLog.objects.create(
            user=user,
            message=message,
            extracted=False,
            raw_output=f"cap reached: {recent_success_count} >= {DAILY_EXTRACTION_CAP} in last 24h",
        )
        return None

    raw_output = ""
    try:
        router = create_llm_router(
            "light",
            "background",
            check=is_json_reply,
            in_request=True,
            deadline=settings.AI_POOL_MEMORY_DEADLINE_SECONDS,
        )
        response = router.generate(
            messages=[
                {
                    "role": "user",
                    "content": build_extractor_user_message(user_message, assistant_response),
                }
            ],
            system_prompt=EXTRACTOR_SYSTEM_PROMPT,
            json=True,
        )
        raw_output = response.content
        payload = parse_json_reply(raw_output)
    except Exception as exc:
        MemoryExtractionLog.objects.create(
            user=user,
            message=message,
            extracted=False,
            raw_output=f"{type(exc).__name__}: {exc}\n---raw---\n{raw_output[:1000]}",
        )
        return None

    if not payload.get("remember"):
        MemoryExtractionLog.objects.create(
            user=user,
            message=message,
            extracted=False,
            raw_output=raw_output[:2000],
        )
        return None

    content = payload.get("content")
    # Only text is a note: a number, list or object counts as no content.
    content = content.strip() if isinstance(content, str) else ""
    if not content:
        MemoryExtractionLog.objects.create(
            user=user,
            message=message,
            extracted=False,
            raw_output=f"remember=true but content empty\n{raw_output[:1000]}",
        )
        return None

    category = payload.get("category")
    if category not in VALID_CATEGORIES:
        category = "other"

    # Cap content to the same limit the serializer enforces.
    content = content[:MAX_NOTE_CONTENT_LENGTH]

    note = MemoryNote.objects.create(
        user=user,
        content=content,
        category=category,
        source="assistant_detected",
        language=user.target_language,
    )
    MemoryExtractionLog.objects.create(
        user=user,
        message=message,
        note=note,
        extracted=True,
        raw_output=raw_output[:2000],
    )
    return note
