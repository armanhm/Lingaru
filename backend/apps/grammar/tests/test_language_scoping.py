"""The grammar hub reads only the learner's mastery in the target language (issue #90)."""

from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.grammar.models import GrammarCategory, GrammarMastery, GrammarTopic
from tests.factories import UserFactory


def _topic(language, slug):
    category = GrammarCategory.objects.create(
        name=f"Category {language}", slug=f"cat-{slug}", language=language
    )
    return GrammarTopic.objects.create(
        category=category, title=slug, slug=slug, explanation=".", language=language
    )


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", [("fr", "en"), ("en", "fr")])
def test_grammar_hub_ignores_mastery_in_another_language(learner, other):
    user = UserFactory(target_language=learner)
    own = _topic(learner, f"own-{learner}")
    foreign = _topic(other, f"foreign-{other}")
    past = timezone.now() - timedelta(days=1)
    # Mastered and due in the other language: it must count nowhere here.
    GrammarMastery.objects.create(
        user=user, topic=foreign, attempts=20, mastery_score=95, next_review_at=past
    )
    client = APIClient()
    client.force_authenticate(user)

    body = client.get("/api/grammar/hub/").json()

    assert body["total_mastered"] == 0
    assert body["due_for_review"] == 0
    assert body["recommended_topic"]["slug"] == own.slug
