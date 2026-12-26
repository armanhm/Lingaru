import re

from django.utils import timezone
from rest_framework import serializers

from apps.discover.magazine import is_magazine

from .learner.feedback import feedback_view
from .learner.ranking import CAME_BACK_MIN_WEIGHT
from .learner.state import current_mistake_weight
from .models import Attempt, LearnerPointState, LearnerProfile, MapPoint
from .sessions.items import GLOSS_SEPARATORS, strip_english_lead
from .sessions.today import flat_summary, minutes, public_item

_APOSTROPHES = str.maketrans({"\u2019": "'", "\u2018": "'", "\u02bc": "'"})
_FRENCH_LEAD = re.compile(r"^(?:(?:le|la|les|un|une|des|se)\s+|(?:l|s)')", re.IGNORECASE)


class MapPointSerializer(serializers.ModelSerializer):
    class Meta:
        model = MapPoint
        fields = ["key", "kind", "label_fr", "label_en", "cefr_level"]


class LastMistakeSerializer(serializers.ModelSerializer):
    class Meta:
        model = Attempt
        fields = ["prompt", "user_answer", "expected_answer", "source", "created_at"]


def _clean(text) -> str:
    return " ".join(str(text).translate(_APOSTROPHES).split())


def _forms(fr: str, en: str) -> set[str]:
    """How a vocabulary entry can show up in a question: the French with and without its
    article ("la grève", "grève"), and each part of the English gloss without "to" or "the"."""
    fr = _clean(fr)
    forms = {fr, _FRENCH_LEAD.sub("", fr).strip()}
    for part in GLOSS_SEPARATORS.split(_clean(en)):
        part = re.sub(r"\([^)]*\)", " ", part)
        forms.add(strip_english_lead(" ".join(part.split())))
    return {f for f in forms if f}


def _named_in(forms: set[str], texts: list[str]) -> bool:
    for form in forms:
        pattern = re.compile(rf"(?<!\w){re.escape(form)}(?!\w)", re.IGNORECASE)
        if any(pattern.search(t) for t in texts):
            return True
    return False


def open_question_texts(session) -> list[str]:
    """The prompts and options of the questions not answered yet."""
    answers = session.answers or {}
    texts = []
    for item in session.items:
        if item.get("id") in answers:
            continue
        texts.append(_clean(item.get("prompt", "")))
        texts += [_clean(o) for o in item.get("options") or [] if isinstance(o, str)]
    return texts


def _vocabulary(content, open_texts):
    """Key vocabulary; the English of a word that an open question names is left out,
    so the page never shows an answer (Ruling 11)."""
    entries = content.get("key_vocabulary") or content.get("vocabulary") or []
    shown = []
    for entry in entries:
        if isinstance(entry, dict):
            fr = entry.get("fr") or entry.get("french") or entry.get("word") or ""
            en = entry.get("en") or entry.get("english") or ""
            if not isinstance(en, str):
                en = ""
            if isinstance(fr, str) and fr.strip() and _named_in(_forms(fr, en), open_texts):
                entry = {k: v for k, v in entry.items() if k not in ("en", "english")}
        shown.append(entry)
    return shown


def hidden_words(session) -> set[str]:
    """The French forms (lower case) of the key vocabulary that an open question names.

    Empty for a review, which has no article."""
    article = getattr(session, "article", None)
    if article is None:
        return set()
    open_texts = open_question_texts(session)
    content = article.content_json or {}
    hidden = set()
    for entry in content.get("key_vocabulary") or content.get("vocabulary") or []:
        if not isinstance(entry, dict):
            continue
        fr = entry.get("fr") or entry.get("french") or entry.get("word") or ""
        en = entry.get("en") or entry.get("english") or ""
        if not isinstance(fr, str) or not fr.strip():
            continue
        if _named_in(_forms(fr, en if isinstance(en, str) else ""), open_texts):
            hidden |= {f.lower() for f in _forms(fr, "")}
    return hidden


def article_payload(article, open_texts=()):
    """The session article as the Today page needs it."""
    if article is None:
        return None
    content = article.content_json or {}
    return {
        "id": article.id,
        "title": article.title,
        "topic": article.topic,
        "is_magazine": is_magazine(article),
        "article_fr": content.get("article_fr", ""),
        "article_en": content.get("article_en", ""),
        "key_vocabulary": _vocabulary(content, list(open_texts)),
    }


def key_vocabulary(session):
    """The article's vocabulary as the learner may see it now, or None without an article."""
    if session.article is None:
        return None
    return _vocabulary(session.article.content_json or {}, open_question_texts(session))


def _mark_view(result, labels):
    corrections = [
        {**c, "label_fr": labels.get(c.get("point"))}
        for c in (result.get("corrections") or [])
        if isinstance(c, dict)
    ]
    return {
        "score": result.get("score"),
        "level": result.get("level"),
        "corrections": corrections,
        "target_used": result.get("target_used"),
    }


def _target_key(item):
    points = item.get("points") or []
    return points[0] if points and isinstance(points[0], str) else None


def point_labels(answers, items=()):
    """label_fr by key for the items' target points and the points named in the marked
    answers' corrections (one query)."""
    keys = {
        c.get("point")
        for a in answers
        if a.status == "marked" and isinstance(a.result, dict)
        for c in a.result.get("corrections") or []
        if isinstance(c, dict) and c.get("point")
    }
    keys |= {key for key in map(_target_key, items) if key}
    if not keys:
        return {}
    return dict(MapPoint.objects.filter(key__in=keys).values_list("key", "label_fr"))


def practice_payload(item, answer=None, labels=None) -> dict:
    """A writing or speaking item with its target point and the learner's answer (None
    before one is sent)."""
    view = None
    if answer is not None:
        mark = None
        if answer.status == "marked" and isinstance(answer.result, dict):
            mark = _mark_view(answer.result, labels or {})
        view = {"id": answer.id, "status": answer.status, "given": answer.given, "mark": mark}
    key = _target_key(item)
    target = {"key": key, "label_fr": (labels or {}).get(key)} if key else None
    return {
        "id": item["id"],
        "kind": item["kind"],
        "prompt": item["prompt"],
        "target": target,
        "answer": view,
    }


def practice_items(session):
    """The session's practice items with their answers, in a fixed number of queries."""
    items = session.practice or []
    if not items:
        return []
    answers = list(session.practice_answers.all())
    by_item = {a.item_id: a for a in answers}
    labels = point_labels(answers, items)
    return [practice_payload(i, by_item.get(i["id"]), labels) for i in items]


TARGET_REASONS = frozenset({"came_back", "due", "weak", "new_word", "new_trap", "new"})


def _target_reason(point: MapPoint, state: LearnerPointState | None, now) -> str:
    """Why a target appears in Today's session, from the learner's current state.

    Only for sessions built before the reasons were saved: answering today's questions
    changes the state, so a saved reason is always preferred."""
    if state is not None and state.attempts > 0:
        if current_mistake_weight(state, now) >= CAME_BACK_MIN_WEIGHT:
            return "came_back"
        if state.due_at is not None and state.due_at <= now:
            return "due"
        return "weak"
    if point.kind == "trap":
        return "new_trap"
    if point.kind == "word":
        return "new_word"
    return "new"


def _target_payloads(session) -> list[dict]:
    """The session's targets with read-only learner context and grammar link slug."""
    targets = list(session.targets.select_related("grammar_topic").all())
    if not targets:
        return []
    states = {
        s.point_id: s
        for s in LearnerPointState.objects.filter(
            user_id=session.user_id, point_id__in=[p.pk for p in targets]
        )
    }
    saved = session.target_reasons if isinstance(session.target_reasons, dict) else {}
    now = timezone.now()
    out = []
    for p in targets:
        state = states.get(p.pk)
        reason = saved.get(p.key)
        if reason not in TARGET_REASONS:
            reason = _target_reason(p, state, now)
        attempts = state.attempts if state is not None else 0
        out.append(
            {
                "key": p.key,
                "label_fr": p.label_fr,
                "label_en": p.label_en,
                "kind": p.kind,
                "grammar_slug": p.grammar_topic.slug if p.grammar_topic_id else None,
                "attempts": attempts,
                "strength": round(state.strength, 2)
                if (state is not None and attempts > 0)
                else None,
                "reason": reason,
            }
        )
    return out


def today_payload(session):
    """The whole Today response for a session."""
    answers = session.answers or {}
    return {
        "id": session.id,
        "date": session.date.isoformat(),
        "status": session.status,
        "minutes": minutes(session),
        "article": article_payload(session.article, open_question_texts(session)),
        "weather": session.weather,
        "items": [public_item(i, answers.get(i.get("id"))) for i in session.items],
        "examples": session.examples,
        "practice": practice_items(session),
        "steps": session.steps,
        **flat_summary(session),
        "targets": _target_payloads(session),
        "returning_mistakes": session.returning_mistakes,
        "feedback": feedback_view(session),
        "interests_set": LearnerProfile.objects.filter(
            user_id=session.user_id, interests_set=True
        ).exists(),
    }
