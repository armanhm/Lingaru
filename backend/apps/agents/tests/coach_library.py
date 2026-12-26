"""A small grammar library for the tests of the grammar coach."""

from datetime import timedelta
from itertools import count

from django.utils import timezone
from rest_framework.test import APIClient

from apps.agents.models import Agent
from apps.core.attempts import record_attempt
from apps.core.models import MapPoint
from apps.grammar.models import GrammarCategory, GrammarDrillItem, GrammarTopic

_refs = count()


def coach_agent(**fields):
    return Agent.objects.create(
        **{"slug": "grammar-coach", "name": "Grammar Coach", "system_prompt": "p", **fields}
    )


def client_of(user):
    api = APIClient()
    api.force_authenticate(user)
    return api


def make_topic(slug, level="B1", *, order=0, drills=6, category="verbes", language="fr", **fields):
    """A topic with its map point. Question i has the answer "ai" and the difficulty i // 2 + 1."""
    category, _ = GrammarCategory.objects.get_or_create(
        slug=category, language=language, defaults={"name": category}
    )
    topic = GrammarTopic.objects.create(
        category=category,
        slug=slug,
        title=f"Le point {slug}",
        cefr_level=level,
        order=order,
        language=language,
        **{
            "summary": f"Le résumé de {slug}.",
            "explanation": f"Toute la règle de {slug}.",
            "formula": "avoir + participe",
            "examples": [
                {"fr": "J'ai fini.", "en": "I finished."},
                {"fr": "Tu as vu.", "en": "You saw."},
                {"fr": "Il a lu.", "en": "He read."},
            ],
            "common_mistakes": [
                {"wrong": "J'ai allé.", "right": "Je suis allé.", "note": "Aller prend être."}
            ],
            **fields,
        },
    )
    for i in range(drills):
        GrammarDrillItem.objects.create(
            topic=topic,
            type="mcq",
            prompt=f"{slug} {i} ___",
            correct_answer="ai",
            options=["ai", "as", "a"],
            explanation=f"Parce que {i}.",
            difficulty=i // 2 + 1,
            language=language,
        )
    if language == "fr":
        MapPoint.objects.create(
            kind="grammar",
            key=f"grammar:{slug}",
            label_fr=topic.title,
            cefr_level=level,
            grammar_topic=topic,
        )
    return topic


def attempt(user, topic, correct, *, days_ago=0.0, source="grammar_drill", **fields):
    return record_attempt(
        user,
        source=source,
        source_ref=f"test:{next(_refs)}",
        skill="structures",
        is_correct=correct,
        created_at=timezone.now() - timedelta(days=days_ago),
        points=[topic.map_points.get()],
        **fields,
    )
