"""Query-count regressions for the grammar hub, categories and diagnostic
session start (issue #94). Each count is fixed whatever the number of
categories or topics."""

from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from apps.grammar.models import (
    GrammarCategory,
    GrammarDrillItem,
    GrammarMastery,
    GrammarTopic,
)

User = get_user_model()


@pytest.fixture
def user(db):
    return User.objects.create_user(
        username="grammar_reader",
        email="gr@example.com",
        password="x",
        target_language="fr",
    )


@pytest.fixture
def client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


def _build(categories=4, topics_per_category=3, drills=2, level="B2"):
    topics = []
    for c in range(categories):
        cat = GrammarCategory.objects.create(
            slug=f"cat-{c}", name=f"Category {c}", language="fr", order=c
        )
        for t in range(topics_per_category):
            topic = GrammarTopic.objects.create(
                category=cat,
                slug=f"cat-{c}-topic-{t}",
                title=f"Topic {c}.{t}",
                cefr_level=level,
                language="fr",
                order=t,
                explanation="x",
            )
            for d in range(drills):
                GrammarDrillItem.objects.create(
                    topic=topic, type="mcq", prompt=f"p{d}", correct_answer="a"
                )
            topics.append(topic)
        # An inactive topic is never counted.
        GrammarTopic.objects.create(
            category=cat,
            slug=f"cat-{c}-hidden",
            title="Hidden",
            language="fr",
            is_active=False,
            explanation="x",
        )
    return topics


@pytest.mark.django_db
def test_categories_count_active_topics_in_one_query(client, django_assert_num_queries):
    _build(categories=5)

    with django_assert_num_queries(1):
        response = client.get("/api/grammar/categories/")

    assert response.status_code == 200
    assert [row["topic_count"] for row in response.data] == [3] * 5


@pytest.mark.django_db
def test_hub_with_a_due_topic_is_constant(client, user, django_assert_num_queries):
    topics = _build(categories=5)
    now = timezone.now()
    GrammarMastery.objects.create(
        user=user, topic=topics[4], mastery_score=40, next_review_at=now - timedelta(days=2)
    )
    GrammarMastery.objects.create(
        user=user,
        topic=topics[7],
        mastery_score=95,
        attempts=10,
        correct_count=10,
        next_review_at=now - timedelta(days=1),
    )
    GrammarMastery.objects.create(
        user=user, topic=topics[9], mastery_score=10, next_review_at=now + timedelta(days=3)
    )

    with django_assert_num_queries(5):
        response = client.get("/api/grammar/hub/")

    assert response.status_code == 200
    data = response.data
    assert len(data["categories"]) == 5
    assert all(c["topic_count"] == 3 for c in data["categories"])
    assert data["total_topics"] == 15
    assert data["due_for_review"] == 2
    assert data["recommended_topic"]["slug"] == topics[4].slug
    assert data["recommended_topic"]["drill_count"] == 2
    assert data["recommended_topic"]["mastery"] == 40
    assert data["recommended_topic"]["category_slug"] == topics[4].category.slug


@pytest.mark.django_db
def test_hub_for_a_new_learner_is_constant(client, django_assert_num_queries):
    topics = _build(categories=5)

    with django_assert_num_queries(5):
        response = client.get("/api/grammar/hub/")

    assert response.status_code == 200
    data = response.data
    assert data["due_for_review"] == 0
    assert data["total_mastered"] == 0
    assert data["recommended_topic"]["slug"] == topics[0].slug
    assert data["recommended_topic"]["status"] == "not_started"
    assert data["recommended_topic"]["mastery"] == 0


@pytest.mark.django_db
def test_diagnostic_start_does_not_query_per_topic(client, django_assert_num_queries):
    _build(categories=4, topics_per_category=3, level="B2")

    with django_assert_num_queries(3):
        response = client.post(
            "/api/grammar/sessions/start/", {"mode": "diagnostic"}, format="json"
        )

    assert response.status_code == 201, response.data
    assert len(response.data["items"]) == 12


@pytest.mark.django_db
def test_diagnostic_fallback_samples_any_level(client, django_assert_num_queries):
    # Too few topics at the learner's level: the fallback samples any level.
    _build(categories=4, topics_per_category=4, level="C2")

    with django_assert_num_queries(5):
        response = client.post(
            "/api/grammar/sessions/start/", {"mode": "diagnostic"}, format="json"
        )

    assert response.status_code == 201, response.data
    items = response.data["items"]
    assert len(items) == 12
    assert len({item["id"] for item in items}) == 12
