from rest_framework import serializers

from .models import Attempt, MapPoint
from .sessions.items import TRANSLATE_PREFIX
from .sessions.today import minutes, public_item, summary


class MapPointSerializer(serializers.ModelSerializer):
    class Meta:
        model = MapPoint
        fields = ["key", "kind", "label_fr", "label_en", "cefr_level"]


class LastMistakeSerializer(serializers.ModelSerializer):
    class Meta:
        model = Attempt
        fields = ["prompt", "user_answer", "expected_answer", "source", "created_at"]


def _vocabulary(content, hidden):
    """Key vocabulary; the English of a word still being asked is left out."""
    entries = content.get("key_vocabulary") or content.get("vocabulary") or []
    shown = []
    for entry in entries:
        if isinstance(entry, dict):
            fr = entry.get("fr") or entry.get("french") or entry.get("word") or ""
            if isinstance(fr, str) and fr.strip() in hidden:
                entry = {k: v for k, v in entry.items() if k not in ("en", "english")}
        shown.append(entry)
    return shown


def article_payload(article, hidden=frozenset()):
    """The session article as the Today page needs it."""
    if article is None:
        return None
    content = article.content_json or {}
    return {
        "id": article.id,
        "title": article.title,
        "article_fr": content.get("article_fr", ""),
        "article_en": content.get("article_en", ""),
        "key_vocabulary": _vocabulary(content, hidden),
    }


def today_payload(session):
    """The whole Today response for a session."""
    answers = session.answers or {}
    asked = {
        i["prompt"].removeprefix(TRANSLATE_PREFIX).strip()
        for i in session.items
        if i.get("prompt", "").startswith(TRANSLATE_PREFIX) and i.get("id") not in answers
    }
    return {
        "id": session.id,
        "date": session.date.isoformat(),
        "status": session.status,
        "minutes": minutes(session),
        "article": article_payload(session.article, asked),
        "weather": session.weather,
        "items": [public_item(i, answers.get(i.get("id"))) for i in session.items],
        "examples": session.examples,
        "steps": session.steps,
        **summary(session),
        "targets": [
            {"key": p.key, "label_fr": p.label_fr, "label_en": p.label_en, "kind": p.kind}
            for p in session.targets.all()
        ],
        "returning_mistakes": session.returning_mistakes,
    }
