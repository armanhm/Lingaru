"""Pins per-language scoping of MemoryNote in assemble_user_context
and maybe_extract_note (v2.0.0)."""

from unittest import mock

import pytest
from django.contrib.auth import get_user_model

from apps.memory.models import MemoryNote
from services.llm.base import LLMResponse
from services.memory import assemble_user_context
from services.memory.extractor import maybe_extract_note

User = get_user_model()


@pytest.mark.django_db
def test_context_only_includes_notes_matching_target_language():
    """User in FR mode sees only FR notes; EN mode sees only EN notes."""
    user = User.objects.create_user(
        username="lang_user", email="lu@x.com", password="x", target_language="fr"
    )
    MemoryNote.objects.create(user=user, content="FR-goal", category="goal", language="fr")
    MemoryNote.objects.create(user=user, content="EN-goal", category="goal", language="en")

    out = assemble_user_context(user)
    assert "FR-goal" in out
    assert "EN-goal" not in out

    user.target_language = "en"
    user.save()
    out = assemble_user_context(user)
    assert "EN-goal" in out
    assert "FR-goal" not in out


@pytest.mark.django_db
def test_extractor_writes_note_with_callers_target_language():
    """maybe_extract_note tags new notes with the caller's target_language."""
    user = User.objects.create_user(
        username="en_user", email="en@x.com", password="x", target_language="en"
    )
    fake_router = mock.Mock()
    fake_router.generate.return_value = LLMResponse(
        content='{"remember": true, "content": "User prefers mornings", "category": "preference"}',
        provider="groq",
        tokens_used=10,
    )

    with mock.patch("services.memory.extractor.create_llm_router", return_value=fake_router):
        note = maybe_extract_note(
            user=user,
            user_message="remember I prefer mornings",
            assistant_response="ok",
        )

    assert note is not None
    assert note.language == "en"


def _topic_and_lesson(language):
    from apps.content.models import Lesson, Question, Topic

    topic = Topic.objects.create(
        name_fr=f"Theme {language}",
        name_en=f"Topic {language}",
        order=1,
        difficulty_level=1,
        language=language,
    )
    lesson = Lesson.objects.create(
        topic=topic,
        type="vocab",
        title=f"Lesson {language}",
        order=1,
        difficulty=1,
        language=language,
    )
    question = Question.objects.create(
        lesson=lesson,
        type="mcq",
        prompt="Prompt",
        correct_answer="a",
        difficulty=1,
        language=language,
    )
    return lesson, question


def _grammar_topic(language, title):
    from apps.grammar.models import GrammarCategory, GrammarTopic

    category = GrammarCategory.objects.create(
        name=f"Category {language}", slug=f"category-{language}", language=language
    )
    topic = GrammarTopic.objects.create(
        category=category,
        title=title,
        slug=f"topic-{language}",
        explanation="x",
        language=language,
    )
    return topic


def _learner(language):
    return User.objects.create_user(
        username=f"ctx_{language}",
        email=f"ctx_{language}@x.com",
        password="x",
        target_language=language,
    )


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", [("fr", "en"), ("en", "fr")])
def test_context_mock_exam_count_reads_only_the_learners_language(learner, other):
    from django.utils import timezone

    from apps.exam_prep.models import ExamSession

    user = _learner(learner)
    for language in (learner, other, other):
        ExamSession.objects.create(
            user=user,
            section="CO",
            cefr_level="B1",
            mode="mock",
            completed_at=timezone.now(),
            language=language,
        )

    out = assemble_user_context(user)

    assert "1 mock exam" in out and "mock exams" not in out


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", [("fr", "en"), ("en", "fr")])
def test_context_lessons_reviews_mistakes_and_topics_read_only_the_learners_language(
    learner, other
):
    """Lessons, SRS reviews, mistakes and weakest topics in the other language stay
    out of the learner context; a chat correction (no question) stays in. Mistakes are
    counted for a learner of English only (#127)."""
    from django.utils import timezone

    from apps.gamification.models import XPTransaction
    from apps.grammar.models import GrammarMastery
    from apps.progress.models import LessonCompletion, MistakeEntry, SRSCard
    from apps.progress.services import SRS_REVIEW_ACTIVITY, srs_review_source_id

    user = _learner(learner)
    own_lesson, own_question = _topic_and_lesson(learner)
    other_lesson, other_question = _topic_and_lesson(other)

    LessonCompletion.objects.create(user=user, lesson=own_lesson)
    LessonCompletion.objects.create(user=user, lesson=other_lesson)
    LessonCompletion.objects.create(user=user, lesson=_topic_and_lesson(other)[0])
    for word, language in (("one", learner), ("two", other), ("three", other)):
        card = SRSCard.objects.create(user=user, word=word, language=language, last_quality=4)
        XPTransaction.objects.create(
            user=user,
            activity_type=SRS_REVIEW_ACTIVITY,
            xp_amount=10,
            source_id=srs_review_source_id(card.id, timezone.localdate()),
        )
    for question, kind, lang in (
        (own_question, "gender", learner),
        (other_question, "spelling", other),
        (None, "other", learner),
        (None, "preposition", other),
    ):
        MistakeEntry.objects.create(
            user=user,
            question=question,
            language=lang,
            user_answer="b",
            correct_answer="a",
            mistake_type=kind,
        )
    for language, title, score in ((learner, "Own topic", 40.0), (other, "Other topic", 10.0)):
        topic = _grammar_topic(language, title)
        GrammarMastery.objects.create(user=user, topic=topic, attempts=3, mastery_score=score)

    out = assemble_user_context(user)

    assert "1 lesson completed" in out
    assert "1 SRS review" in out and "SRS reviews" not in out
    assert "spelling" not in out and "preposition" not in out
    if learner == "en":
        assert "gender (1x)" in out and "other (1x)" in out
    else:
        assert "Recent mistakes" not in out
    assert "Own topic" in out and "Other topic" not in out


@pytest.mark.django_db
def test_context_mock_count_takes_finished_exams_and_not_empty_closed_ones():
    from django.utils import timezone

    from apps.exam_prep.models import ExamExercise, ExamResponse, ExamSession

    user = _learner("fr")
    ex = ExamExercise.objects.create(section="CE", cefr_level="B1", title="t", language="fr")

    def closed(kind, mode="mock"):
        return ExamSession.objects.create(
            user=user,
            section="CE",
            cefr_level="",
            mode=mode,
            kind=kind,
            completed_at=timezone.now(),
            language="fr",
        )

    finished = closed("exam_short")
    finished.score = 0
    finished.save(update_fields=["score"])
    ExamResponse.objects.create(session=finished, exercise=ex, user_answer="a", is_correct=False)
    closed("exam_short")  # closed with no answer: not counted
    grading = closed("exam_short")  # a writing test still being graded: not counted yet
    ExamResponse.objects.create(session=grading, exercise=ex, user_answer="a")
    closed("practice")  # a mock as today, counted with or without answers

    out = assemble_user_context(user)

    assert "2 mock exams" in out
