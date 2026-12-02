from rest_framework import serializers

from .models import Attempt, MapPoint
from .sessions.today import minutes, public_item, summary


class MapPointSerializer(serializers.ModelSerializer):
    class Meta:
        model = MapPoint
        fields = ["key", "kind", "label_fr", "label_en", "cefr_level"]


class LastMistakeSerializer(serializers.ModelSerializer):
    class Meta:
        model = Attempt
        fields = ["prompt", "user_answer", "expected_answer", "source", "created_at"]


def article_payload(article):
    """The session article as the Today page needs it."""
    if article is None:
        return None
    content = article.content_json or {}
    return {
        "id": article.id,
        "title": article.title,
        "article_fr": content.get("article_fr", ""),
        "article_en": content.get("article_en", ""),
        "key_vocabulary": content.get("key_vocabulary") or content.get("vocabulary") or [],
    }


def today_payload(session):
    """The whole Today response for a session."""
    answers = session.answers or {}
    return {
        "id": session.id,
        "date": session.date.isoformat(),
        "status": session.status,
        "minutes": minutes(session),
        "article": article_payload(session.article),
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
