"""The five tools the AI may call while answering a follow-up.

Tools read only; the one write is the dictionary cache, through the same lookup the
Dictionary page runs. A tool never raises: a failure comes back as text the model can read.
"""

import json
import logging
from dataclasses import dataclass
from datetime import timedelta

from django.utils import timezone

from apps.core.followups.limits import TOOL_RESULT_MAX
from apps.core.models import Attempt, DailySession, FollowUp, MapPoint, ReviewSession
from apps.core.serializers import _FRENCH_LEAD, hidden_words, key_vocabulary
from apps.dictionary.cache import CacheMissResult
from apps.dictionary.lookup import conjugate_verb, lookup_word
from services.llm.tools import INVALID_ARGUMENTS, ToolCall, ToolSpec

logger = logging.getLogger(__name__)

HIDDEN_WORD_TEXT = "This word is asked in one of today's questions; answer it first."
LOOKUP_FAILED = "The lookup failed"
MISTAKES_SHOWN = 10


@dataclass
class FollowUpContext:
    user: object
    followup: FollowUp
    session: DailySession | ReviewSession
    item: dict | None
    point_keys: list[str]
    hidden: set[str]


@dataclass
class ToolResult:
    text: str
    step: dict


def context_for(followup: FollowUp) -> FollowUpContext:
    session = followup.daily_session or followup.review_session
    item = None
    if followup.item_id:
        item = next((i for i in session.items if i.get("id") == followup.item_id), None)
    point_keys = [k for k in (item or {}).get("points") or [] if isinstance(k, str)]
    return FollowUpContext(
        user=followup.user,
        followup=followup,
        session=session,
        item=item,
        point_keys=point_keys,
        hidden=hidden_words(session),
    )


def _string_param(description: str) -> dict:
    return {"type": "string", "description": description}


TOOL_SPECS = [
    ToolSpec(
        "dictionary",
        "Look a word up in the dictionary: lemma, part of speech, gender, meanings, examples.",
        {
            "type": "object",
            "properties": {"word": _string_param("The word or short phrase.")},
            "required": ["word"],
        },
    ),
    ToolSpec(
        "conjugate",
        "The conjugation table of a French verb, or one tense of it.",
        {
            "type": "object",
            "properties": {
                "verb": _string_param("The infinitive."),
                "tense": _string_param("Optional tense name, such as Présent."),
            },
            "required": ["verb"],
        },
    ),
    ToolSpec(
        "map_point",
        "A point of the learner's map (a theme, grammar topic, word or trap), by key or word.",
        {
            "type": "object",
            "properties": {
                "key": _string_param("The point key."),
                "word": _string_param("The French label, when the key is not known."),
            },
        },
    ),
    ToolSpec(
        "my_mistakes",
        "This learner's recent wrong answers on the question's points, or on one point.",
        {
            "type": "object",
            "properties": {"key": _string_param("Optional point key.")},
        },
    ),
    ToolSpec(
        "session_text",
        "The session's text (and weather lines), or for a review the question itself.",
        {"type": "object", "properties": {}},
    ),
]


def _dump(data) -> str:
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))


def _text_arg(call: ToolCall, name: str) -> str:
    value = call.arguments.get(name)
    return value.strip() if isinstance(value, str) else ""


def _is_hidden(ctx: FollowUpContext, word: str) -> bool:
    word = word.lower()
    return word in ctx.hidden or _FRENCH_LEAD.sub("", word).strip() in ctx.hidden


def _point_hidden(ctx: FollowUpContext, point: MapPoint) -> bool:
    """True when the point is a word that an open question asks about."""
    if not ctx.hidden:
        return False
    suffix = point.key.split(":", 1)[-1]
    return any(_is_hidden(ctx, w) for w in (point.label_fr, suffix) if w)


def _dictionary(ctx, call) -> tuple[str, str]:
    word = _text_arg(call, "word")
    if not word:
        return "A word is required", word
    if _is_hidden(ctx, word):
        return HIDDEN_WORD_TEXT, word
    try:
        found = lookup_word(
            word, ctx.user.target_language, default_cefr=getattr(ctx.user, "target_level", None)
        )
    except (CacheMissResult, ValueError):
        return LOOKUP_FAILED, word
    return _dump(found["result"]), word


def _conjugate(ctx, call) -> tuple[str, str]:
    verb = _text_arg(call, "verb")
    if not verb:
        return "A verb is required", verb
    if ctx.user.target_language == "en":
        return "Conjugation is not available for English", verb
    try:
        found = conjugate_verb(
            verb, ctx.user.target_language, default_cefr=getattr(ctx.user, "target_level", None)
        )
    except (CacheMissResult, ValueError):
        return LOOKUP_FAILED, verb
    table = found["result"]
    tense = _text_arg(call, "tense").lower()
    tenses = table.get("tenses") if isinstance(table, dict) else None
    if tense and isinstance(tenses, dict):
        for name, forms in tenses.items():
            if name.lower() == tense:
                table = {"verb": table.get("verb", verb), "tense": name, "forms": forms}
                break
    return _dump(table), verb


def _find_point(call) -> MapPoint | None:
    key, word = _text_arg(call, "key"), _text_arg(call, "word")
    if key:
        return MapPoint.objects.filter(key__iexact=key).select_related("grammar_topic").first()
    if word:
        points = MapPoint.objects.select_related("grammar_topic")
        return (
            points.filter(label_fr__iexact=word).first()
            or points.filter(label_en__iexact=word).first()
        )
    return None


def _map_point(ctx, call) -> tuple[str, str]:
    arg = _text_arg(call, "key") or _text_arg(call, "word")
    point = _find_point(call)
    if point is None:
        return "not found", arg
    data = {"kind": point.kind, "label_fr": point.label_fr}
    if not _point_hidden(ctx, point):
        data["label_en"] = point.label_en
    data["cefr_level"] = point.cefr_level
    topic = point.grammar_topic
    if topic is not None:
        data["explanation"] = topic.summary or topic.explanation
    return _dump(data), arg


def _my_mistakes(ctx, call) -> tuple[str, str, dict]:
    key = _text_arg(call, "key")
    keys = [key] if key else ctx.point_keys
    points = list(MapPoint.objects.filter(key__in=keys))
    hidden = [p for p in points if _point_hidden(ctx, p)]
    wrong = Attempt.objects.filter(user=ctx.user, is_correct=False, points__key__in=keys)
    wrong = wrong.exclude(points__in=hidden).distinct()
    week = wrong.filter(created_at__gte=timezone.now() - timedelta(days=7)).count()
    recent = [
        {
            "prompt": a.prompt,
            "user_answer": a.user_answer,
            "expected_answer": a.expected_answer,
            "date": a.created_at.date().isoformat(),
        }
        for a in wrong.order_by("-created_at")[:MISTAKES_SHOWN]
    ]
    point = next((p for p in points if p.key == keys[0]), None) if keys else None
    if point is None:
        arg = key
    elif point in hidden:
        arg = point.label_fr
    else:
        arg = point.label_en or point.key
    data = {"wrong_answers": recent, "this_week": week, "total": wrong.count()}
    return _dump(data), arg, {"count": week}


def _session_text(ctx, call) -> tuple[str, str]:
    session = ctx.session
    if isinstance(session, ReviewSession):
        item = ctx.item
        if item is None:
            return "There is no question to show", ""
        return _dump({"prompt": item.get("prompt", ""), "options": item.get("options") or []}), ""
    data = {}
    article = session.article
    if article is not None:
        content = article.content_json or {}
        data["title"] = article.title
        data["article_fr"] = content.get("article_fr", "")
        if not ctx.hidden:
            data["article_en"] = content.get("article_en", "")
        data["key_vocabulary"] = key_vocabulary(session) or []
    weather = session.weather
    if weather:
        words = [
            w
            for w in weather.get("words") or []
            if not (isinstance(w, dict) and _is_hidden(ctx, str(w.get("fr", ""))))
        ]
        lines = {"text_fr": weather.get("text_fr", ""), "words": words}
        if not ctx.hidden:
            lines["text_en"] = weather.get("text_en", "")
        data["weather"] = lines
    return (_dump(data) if data else "This session has no text"), ""


_RUNNERS = {
    "dictionary": _dictionary,
    "conjugate": _conjugate,
    "map_point": _map_point,
    "session_text": _session_text,
}


def _error(text: str, arg: str) -> ToolResult:
    return ToolResult(text, {"tool": "error", "arg": arg, "done": True})


def run_tool(ctx: FollowUpContext, call: ToolCall) -> ToolResult:
    """Run one tool call. Never raises; the text is cut to TOOL_RESULT_MAX."""
    try:
        if INVALID_ARGUMENTS in call.arguments:
            return _error("Arguments were not valid JSON", call.name)
        extra = {}
        if call.name == "my_mistakes":
            text, arg, extra = _my_mistakes(ctx, call)
        elif call.name in _RUNNERS:
            text, arg = _RUNNERS[call.name](ctx, call)
        else:
            return _error("Unknown tool", call.name)
        return ToolResult(
            text[:TOOL_RESULT_MAX], {"tool": call.name, "arg": arg, "done": True, **extra}
        )
    except Exception as exc:
        logger.error("Follow-up tool %s failed: %s", call.name, type(exc).__name__)
        return _error(
            LOOKUP_FAILED if call.name in ("dictionary", "conjugate") else "The tool failed",
            call.name,
        )
