"""Celery tasks for content processing, specifically YouTube video lessons."""

import logging
import re

from celery import shared_task
from django.db import transaction

from services.llm.errors import ProviderError
from services.llm.json_reply import JsonReplyError, is_json_reply, parse_json_reply
from services.llm.pool import PoolExhausted

logger = logging.getLogger(__name__)


def _extract_youtube_id(url: str) -> str | None:
    """Extract the 11-char video ID from any YouTube URL format."""
    patterns = [
        r"(?:v=|youtu\.be/|embed/|shorts/)([A-Za-z0-9_-]{11})",
    ]
    for pattern in patterns:
        match = re.search(pattern, url)
        if match:
            return match.group(1)
    return None


class VideoProcessingError(Exception):
    """A video could not be processed. `code` is a fixed reason code, safe to
    store on the VideoLesson and to log (never provider or transcript text)."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class PermanentVideoError(VideoProcessingError):
    """Retrying cannot help: no captions, video unavailable, bad URL, bad reply."""


class TransientVideoError(VideoProcessingError):
    """A blip (network, provider 5xx or rate limit, pool exhausted): retry."""


# Kept as a name for callers that matched the old error.
TranscriptFetchError = TransientVideoError

MAX_RETRIES = 3
BACKOFF_SECONDS = 60
CAPTION_LANGUAGES = ("fr", "en")


def _backoff(retries: int) -> int:
    """Seconds to wait before retry number `retries + 1`: 60, 120, 240."""
    return BACKOFF_SECONDS * 2**retries


def _pick_captions(transcript_list, language: str):
    """The captions for a language, regional variants included (en-GB, fr-CA).

    A manual track wins over an auto-generated one. None when there is none.
    """
    matches = [
        t
        for t in transcript_list
        if str(getattr(t, "language_code", "")).split("-")[0].lower() == language
    ]
    manual = [t for t in matches if not t.is_generated]
    return (manual or matches or [None])[0]


def _read_captions(transcript_list, language: str) -> str | None:
    """The captions of one language (manual first, then auto-generated), or None."""
    found = _pick_captions(transcript_list, language)
    if found is None:
        return None
    try:
        return " ".join(seg.text for seg in found.fetch())
    except Exception as exc:
        logger.warning("Caption download failed (%s)", exc.__class__.__name__)
        raise TransientVideoError("fetch_failed") from None


def _fetch_transcript(video_id: str, language: str = "fr") -> tuple[str, str]:
    """Fetch the captions in the lesson's language and, if there, the other one.

    Returns (transcript in `language`, transcript in the other language).

    Raises PermanentVideoError (captions disabled, video unavailable, no
    captions in `language`) or TransientVideoError (YouTube refused or the
    network failed: IP block, rate limit, timeout).
    """
    from youtube_transcript_api import (
        AgeRestricted,
        InvalidVideoId,
        TranscriptsDisabled,
        VideoUnavailable,
        VideoUnplayable,
        YouTubeTranscriptApi,
    )

    other = "en" if language == "fr" else "fr"
    try:
        transcript_list = YouTubeTranscriptApi().list(video_id)
    except TranscriptsDisabled:
        raise PermanentVideoError("captions_disabled") from None
    except InvalidVideoId:
        raise PermanentVideoError("bad_url") from None
    except (VideoUnavailable, VideoUnplayable, AgeRestricted):
        raise PermanentVideoError("video_unavailable") from None
    except Exception as exc:
        # Most commonly RequestBlocked / IpBlocked / TooManyRequests on a
        # datacenter IP, or a network error. Only the class name is kept.
        logger.warning("YouTube refused the caption list (%s)", exc.__class__.__name__)
        raise TransientVideoError("fetch_failed") from None

    primary = _read_captions(transcript_list, language)
    if primary is None:
        raise PermanentVideoError("no_captions")

    try:
        secondary = _read_captions(transcript_list, other) or ""
    except TransientVideoError:
        secondary = ""  # the other language is optional
    return primary, secondary


_SYSTEM_PROMPTS = {
    "fr": (
        "You are a French language teacher assistant. "
        "You extract learning content from French video transcripts. "
        "Always respond with valid JSON only, no markdown, no code fences."
    ),
    "en": (
        "You are an English language teacher assistant. "
        "You extract learning content from English video transcripts. "
        "Always respond with valid JSON only, no markdown, no code fences."
    ),
}


def _call_llm(prompt: str, language: str = "fr") -> str:
    """Call the configured LLM and return the text response."""
    from services.llm.factory import create_llm_router

    router = create_llm_router("writing", "background", check=is_json_reply)
    response = router.generate(
        messages=[{"role": "user", "content": prompt}],
        system_prompt=_SYSTEM_PROMPTS.get(language) or _SYSTEM_PROMPTS["fr"],
        json=True,
    )
    return response.content


# In both prompts the JSON keys are the same and each field holds its own
# language: `french` and `expression_fr` are French, `english` and
# `expression_en` are English. The frontend reads the fields by name.
_PROMPTS = {
    "fr": """
Analyse this French video transcript for a lesson called "{title}".

TRANSCRIPT:
{excerpt}

Extract the following and return ONLY valid JSON in this exact structure:
{{
  "vocabulary": [
    {{
      "french": "le mot",
      "english": "the word",
      "pronunciation": "lə mo",
      "example_sentence": "sentence from transcript using this word",
      "timestamp_hint": "approximate position: beginning/middle/end"
    }}
  ],
  "expressions": [
    {{
      "expression_fr": "avoir du mal à",
      "expression_en": "to have difficulty with",
      "context_sentence": "sentence from transcript using this expression"
    }}
  ],
  "questions": [
    {{
      "type": "mcq",
      "prompt": "question text",
      "correct_answer": "correct option",
      "wrong_answers": ["wrong1", "wrong2", "wrong3"],
      "explanation": "why this answer is correct"
    }},
    {{
      "type": "translate",
      "prompt": "Translate: [French sentence from video]",
      "correct_answer": "English translation",
      "wrong_answers": [],
      "explanation": ""
    }},
    {{
      "type": "fill_blank",
      "prompt": "Complete: [sentence with ___ for the missing word]",
      "correct_answer": "missing word",
      "wrong_answers": [],
      "explanation": ""
    }}
  ]
}}

Rules:
- Extract 5-10 vocabulary items that are B1-B2 level useful words
- Extract 3-5 idiomatic expressions or collocations
- Create 5-8 questions mixing mcq, translate, and fill_blank types
- Base everything strictly on what appears in the transcript
- Keep JSON valid, no trailing commas, no comments
""",
    "en": """
Analyse this English video transcript for a lesson called "{title}".

TRANSCRIPT:
{excerpt}

Extract the following and return ONLY valid JSON in this exact structure:
{{
  "vocabulary": [
    {{
      "french": "le mot",
      "english": "the word",
      "pronunciation": "ðə wɜːd",
      "example_sentence": "sentence from transcript using this word",
      "timestamp_hint": "approximate position: beginning/middle/end"
    }}
  ],
  "expressions": [
    {{
      "expression_fr": "avoir du mal à",
      "expression_en": "to have trouble with",
      "context_sentence": "sentence from transcript using this expression"
    }}
  ],
  "questions": [
    {{
      "type": "mcq",
      "prompt": "question text",
      "correct_answer": "correct option",
      "wrong_answers": ["wrong1", "wrong2", "wrong3"],
      "explanation": "why this answer is correct"
    }},
    {{
      "type": "translate",
      "prompt": "Translate: [English sentence from video]",
      "correct_answer": "French translation",
      "wrong_answers": [],
      "explanation": ""
    }},
    {{
      "type": "fill_blank",
      "prompt": "Complete: [sentence with ___ for the missing word]",
      "correct_answer": "missing word",
      "wrong_answers": [],
      "explanation": ""
    }}
  ]
}}

Rules:
- Write every question prompt in English
- Extract 5-10 vocabulary items that are B1-B2 level useful words
- Extract 3-5 idiomatic expressions or collocations
- Create 5-8 questions mixing mcq, translate, and fill_blank types
- Base everything strictly on what appears in the transcript
- Keep JSON valid, no trailing commas, no comments
""",
}


def _extract_content_from_transcript(
    transcript: str, lesson_title: str, language: str = "fr"
) -> dict:
    """Ask the LLM to extract vocabulary, expressions, and quiz questions."""

    # Trim very long transcripts to avoid token limits
    excerpt = transcript[:6000] if len(transcript) > 6000 else transcript
    template = _PROMPTS.get(language) or _PROMPTS["fr"]
    prompt = template.format(title=lesson_title, excerpt=excerpt)

    raw = _call_llm(prompt, language)
    try:
        return parse_json_reply(raw)
    except JsonReplyError:
        # The pool already tried other models with the JSON check; a reply that
        # still is not JSON will not get better on a retry. The reply is not kept.
        raise PermanentVideoError("bad_reply") from None


def _clip(value, limit: int) -> str:
    return str(value or "")[:limit]


def _save_content(video, extracted: dict, language: str) -> None:
    """Replace the video's generated rows and mark it ready, all or nothing."""
    from apps.content.models import Question, VideoExpression, VideoLesson, VideoVocabulary

    valid_types = {value for value, _ in Question.TYPE_CHOICES}

    vocabulary = [
        VideoVocabulary(
            video_lesson=video,
            french=_clip(item.get("french"), 300),
            english=_clip(item.get("english"), 300),
            pronunciation=_clip(item.get("pronunciation"), 200),
            example_sentence=_clip(item.get("example_sentence"), 10_000),
            timestamp_seconds=0,
        )
        for item in extracted.get("vocabulary") or []
        if isinstance(item, dict)
    ]
    expressions = [
        VideoExpression(
            video_lesson=video,
            expression_fr=_clip(item.get("expression_fr"), 500),
            expression_en=_clip(item.get("expression_en"), 500),
            context_sentence=_clip(item.get("context_sentence"), 10_000),
            timestamp_seconds=0,
        )
        for item in extracted.get("expressions") or []
        if isinstance(item, dict)
    ]
    questions = []
    for item in extracted.get("questions") or []:
        if not isinstance(item, dict):
            continue
        q_type = item.get("type", "mcq")
        wrong = item.get("wrong_answers")
        questions.append(
            Question(
                lesson=video.lesson,
                type=q_type if q_type in valid_types else "mcq",
                # Prefixed so they can be told apart from hand-written ones.
                prompt=f"[VIDEO] {item.get('prompt', '')}",
                correct_answer=str(item.get("correct_answer", "")),
                wrong_answers=wrong if isinstance(wrong, list) else [],
                explanation=str(item.get("explanation", "")),
                difficulty=2,
                language=language,
            )
        )

    with transaction.atomic():
        # Lock the video first: two runs on one video write one after the other.
        VideoLesson.objects.select_for_update().get(pk=video.pk)
        VideoVocabulary.objects.filter(video_lesson=video).delete()
        VideoExpression.objects.filter(video_lesson=video).delete()
        Question.objects.filter(lesson=video.lesson, prompt__startswith="[VIDEO]").delete()
        VideoVocabulary.objects.bulk_create(vocabulary)
        VideoExpression.objects.bulk_create(expressions)
        Question.objects.bulk_create(questions)
        video.status = "ready"
        video.error_message = ""
        video.save(update_fields=["status", "error_message"])


def _classify(exc: Exception) -> VideoProcessingError:
    """Sort any failure into permanent or transient, with a fixed reason code."""
    if isinstance(exc, VideoProcessingError):
        return exc
    if isinstance(exc, (ProviderError, PoolExhausted)):
        return TransientVideoError("ai_unavailable")
    return PermanentVideoError("internal_error")


def _fail(video, code: str) -> None:
    video.status = "failed"
    video.error_message = code
    video.save(update_fields=["status", "error_message"])


@shared_task(name="content.process_video_lesson", bind=True, max_retries=MAX_RETRIES)
def process_video_lesson(self, video_lesson_id: int) -> None:
    """Process a VideoLesson in its lesson's language.

    Fetch captions, ask the AI for content, then write it in one transaction.
    A permanent error sets `failed` with a reason code and stops. A transient
    one retries with backoff (status stays `processing`) and sets `failed`
    only when the retries are used up. Transcripts and model replies are
    never logged or stored in the status.
    """
    from apps.content.models import VideoLesson

    try:
        video = VideoLesson.objects.select_related("lesson").get(pk=video_lesson_id)
    except VideoLesson.DoesNotExist:
        logger.error("VideoLesson %d not found", video_lesson_id)
        return

    language = video.lesson.language
    logger.info("Processing VideoLesson %d (%s)", video_lesson_id, language)

    video.status = "processing"
    video.error_message = ""
    video.language = language
    video.save(update_fields=["status", "error_message", "language"])

    try:
        video_id = _extract_youtube_id(video.youtube_url)
        if not video_id:
            raise PermanentVideoError("bad_url")

        video.youtube_id = video_id
        video.thumbnail_url = f"https://img.youtube.com/vi/{video_id}/mqdefault.jpg"
        video.save(update_fields=["youtube_id", "thumbnail_url"])

        primary, secondary = _fetch_transcript(video_id, language)
        if language == "fr":
            video.transcript_fr, video.transcript_en = primary, secondary
        else:
            video.transcript_en, video.transcript_fr = primary, secondary
        video.save(update_fields=["transcript_fr", "transcript_en"])

        extracted = _extract_content_from_transcript(primary, video.lesson.title, language)
        _save_content(video, extracted, language)
        logger.info("VideoLesson %d processed successfully", video_lesson_id)

    except Exception as exc:
        error = _classify(exc)
        logger.warning(
            "VideoLesson %d failed: %s (%s)",
            video_lesson_id,
            error.code,
            exc.__class__.__name__,
        )
        if isinstance(error, TransientVideoError) and self.request.retries < self.max_retries:
            raise self.retry(exc=error, countdown=_backoff(self.request.retries))
        _fail(video, error.code)
