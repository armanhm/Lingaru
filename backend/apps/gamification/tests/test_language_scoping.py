"""The trend report counts only the learner's target language (issue #90)."""

from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.content.models import Lesson, Question, Topic, Vocabulary
from apps.progress.models import MistakeEntry, SRSCard
from tests.factories import UserFactory


def _lesson(language):
    topic = Topic.objects.create(
        name_fr="Theme", name_en="Topic", order=1, difficulty_level=1, language=language
    )
    return Lesson.objects.create(
        topic=topic, type="vocab", title="Lesson", order=1, difficulty=1, language=language
    )


def _content(user, language, *, cards):
    """A mistake and `cards` due, mastered cards in the language."""
    lesson = _lesson(language)
    question = Question.objects.create(
        lesson=lesson,
        type="fill_blank",
        prompt="Prompt",
        correct_answer="a",
        difficulty=1,
        language=language,
    )
    MistakeEntry.objects.create(
        user=user, question=question, language=language, user_answer="x", correct_answer="a"
    )
    past = timezone.now() - timedelta(days=1)
    for i in range(cards):
        vocab = Vocabulary.objects.create(
            lesson=lesson, french=f"mot{i}", english=f"word{i}", language=language
        )
        SRSCard.objects.create(user=user, vocabulary=vocab, next_review_at=past, interval_days=30)
    # A personal card, saved from a tapped word.
    SRSCard.objects.create(
        user=user,
        word=f"own-{language}",
        meaning="meaning",
        language=language,
        word_key=f"own-{language}",
        next_review_at=past,
        interval_days=30,
    )


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", [("fr", "en"), ("en", "fr")])
def test_trend_report_counts_cards_and_mistakes_in_the_learners_language(learner, other):
    user = UserFactory(target_language=learner)
    _content(user, learner, cards=1)
    _content(user, other, cards=3)
    client = APIClient()
    client.force_authenticate(user)

    body = client.get("/api/gamification/trend/").json()

    assert body["srs"] == {"total": 2, "due": 2, "mastered": 2}
    assert body["week"]["mistakes"] == 1
    assert len(body["sample_mistakes"]) == 1
