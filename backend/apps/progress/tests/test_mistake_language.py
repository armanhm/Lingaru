"""A mistake carries its own language, so a chat correction follows the learner's language
too (follow-up to issue #90)."""

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from rest_framework.test import APIClient

from apps.content.models import Lesson, Question, Topic
from apps.core.practice.chat_recording import record_chat_corrections
from apps.progress.models import MistakeEntry
from apps.progress.services import mistakes_in_language, record_mistake
from tests.factories import UserFactory

PAIRS = [("fr", "en"), ("en", "fr")]
MARK = {"original": "beau", "corrected": "belle", "reason": "Accord.", "point": None}


def _lesson(language, qtype="mcq"):
    topic = Topic.objects.create(
        name_fr=f"T {language}",
        name_en=f"T {language}",
        order=1,
        difficulty_level=1,
        language=language,
    )
    return Lesson.objects.create(
        topic=topic, type="vocab", title="L", order=1, difficulty=1, language=language
    )


def _question(language, qtype="mcq", prompt="Prompt", correct="a"):
    return Question.objects.create(
        lesson=_lesson(language),
        type=qtype,
        prompt=prompt,
        correct_answer=correct,
        wrong_answers=["b", "c"],
        difficulty=1,
        language=language,
    )


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.mark.django_db
@pytest.mark.parametrize("language, other", PAIRS)
def test_record_mistake_takes_the_questions_language(language, other):
    user = UserFactory(target_language=other)
    entry = record_mistake(user, _question(language), "x", "a")
    assert entry.language == language


@pytest.mark.django_db
@pytest.mark.parametrize("language, other", PAIRS)
def test_record_mistake_without_a_question_takes_the_learners_language(language, other):
    user = UserFactory(target_language=language)
    assert record_mistake(user, None, "x", "a").language == language


@pytest.mark.django_db
@pytest.mark.parametrize("language, other", PAIRS)
def test_chat_correction_is_recorded_in_the_learners_language(language, other):
    user = UserFactory(target_language=language)
    stored = record_chat_corrections(user, 7, [MARK])
    entry = MistakeEntry.objects.get(pk=stored[0]["mistake_id"])
    assert entry.language == language
    assert entry.source == "chat"


@pytest.mark.django_db
@pytest.mark.parametrize("language, other", PAIRS)
def test_wrong_quiz_answer_is_recorded_in_the_questions_language(language, other):
    user = UserFactory(target_language=language)
    lesson = _lesson(language)
    question = Question.objects.create(
        lesson=lesson,
        type="mcq",
        prompt="P",
        correct_answer="a",
        wrong_answers=["b", "c"],
        difficulty=1,
        language=language,
    )
    client = _client(user)
    session_id = client.post(
        "/api/practice/quiz/start/", {"lesson_id": lesson.id}, format="json"
    ).json()["session_id"]
    client.post(
        f"/api/practice/quiz/{session_id}/answer/",
        {"question_id": question.id, "answer": "b"},
        format="json",
    )
    assert MistakeEntry.objects.get(user=user).language == language


@pytest.mark.django_db
@pytest.mark.parametrize("language, other", PAIRS)
def test_wrong_conjugation_is_recorded_in_the_questions_language(language, other):
    user = UserFactory(target_language=language)
    Question.objects.create(
        lesson=_lesson(language),
        type="conjugation",
        prompt="Conjugate parler (present, je)",
        correct_answer="parle",
        wrong_answers=[],
        difficulty=1,
        language=language,
    )
    response = _client(user).post(
        "/api/progress/conjugation/check/",
        {"verb": "parler", "tense": "present", "subject": "je", "answer": "parlee"},
        format="json",
    )
    assert response.status_code == 200
    assert MistakeEntry.objects.get(user=user).language == language


@pytest.mark.django_db
def test_a_learner_who_switches_language_sees_only_the_new_languages_mistakes():
    user = UserFactory(target_language="fr")
    record_mistake(user, _question("fr"), "x", "fr-quiz")
    record_chat_corrections(user, 1, [MARK])  # a French chat correction
    user.target_language = "en"
    user.save()
    record_mistake(user, _question("en"), "x", "en-quiz")
    record_chat_corrections(user, 2, [{**MARK, "corrected": "en-chat"}])

    client = _client(user)
    body = client.get("/api/progress/mistakes/").json()
    rows = body["results"] if isinstance(body, dict) else body
    assert sorted(row["correct_answer"] for row in rows) == ["en-chat", "en-quiz"]

    only_fr = MistakeEntry.objects.filter(user=user).filter(mistakes_in_language("fr"))
    assert sorted(only_fr.values_list("correct_answer", flat=True)) == ["belle", "fr-quiz"]


BEFORE = [("progress", "0004_composite_indexes")]
AFTER = [("progress", "0006_backfill_mistake_language")]


def _migrate(targets):
    executor = MigrationExecutor(connection)
    executor.loader.build_graph()
    executor.migrate(targets)
    return executor.loader.project_state(targets).apps


@pytest.mark.django_db(transaction=True)
def test_backfill_uses_the_question_else_the_learners_language_and_reverses():
    learner_en = UserFactory(target_language="en")
    learner_fr = UserFactory(target_language="fr")
    try:
        old = _migrate(BEFORE)
        Mistake = old.get_model("progress", "MistakeEntry")
        Topic_ = old.get_model("content", "Topic")
        Lesson_ = old.get_model("content", "Lesson")
        Question_ = old.get_model("content", "Question")

        def question(language):
            topic = Topic_.objects.create(
                name_fr="t", name_en="t", order=1, difficulty_level=1, language=language
            )
            lesson = Lesson_.objects.create(
                topic=topic, type="vocab", title="L", order=1, difficulty=1, language=language
            )
            return Question_.objects.create(
                lesson=lesson,
                type="mcq",
                prompt="p",
                correct_answer="a",
                difficulty=1,
                language=language,
            )

        def mistake(user, q=None):
            return Mistake.objects.create(
                user_id=user.pk, question=q, user_answer="x", correct_answer="a"
            ).pk

        # A French question answered by a learner now on English keeps French.
        with_fr_question = mistake(learner_en, question("fr"))
        with_en_question = mistake(learner_fr, question("en"))
        chat_en = mistake(learner_en)
        chat_fr = mistake(learner_fr)

        new = _migrate(AFTER)
        Mistake = new.get_model("progress", "MistakeEntry")
        got = {
            pk: Mistake.objects.get(pk=pk).language
            for pk in (with_fr_question, with_en_question, chat_en, chat_fr)
        }
        assert got == {
            with_fr_question: "fr",
            with_en_question: "en",
            chat_en: "en",
            chat_fr: "fr",
        }

        old = _migrate(BEFORE)
        Mistake = old.get_model("progress", "MistakeEntry")
        assert Mistake.objects.count() == 4
        assert not hasattr(Mistake, "language")
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())
