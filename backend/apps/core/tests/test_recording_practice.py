from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.content.models import Lesson, Question, Topic, Vocabulary
from apps.core.models import Attempt, MapPoint
from apps.practice.models import QuizAnswer, QuizSession
from apps.progress.models import MistakeEntry, SRSCard

User = get_user_model()

PATCH_TARGET = "apps.core.attempts.record_attempt"


def _make_user(lang, name="rp"):
    return User.objects.create_user(
        username=f"{name}_{lang}",
        email=f"{name}_{lang}@example.com",
        password="pw12345!x",
        target_language=lang,
    )


@pytest.fixture
def fr_user(db):
    return _make_user("fr")


@pytest.fixture
def en_user(db):
    return _make_user("en")


def _client(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.fixture
def topic(db):
    return Topic.objects.create(name_fr="Voyage", name_en="Travel", order=1, difficulty_level=1)


@pytest.fixture
def lesson(topic):
    return Lesson.objects.create(topic=topic, type="vocab", title="L1", order=1, difficulty=1)


@pytest.fixture
def theme(topic):
    return MapPoint.objects.create(kind="theme", key="theme:voyage", label_fr="Voyage", topic=topic)


# ---- lesson quiz ----


def _question(lesson, qtype="fill_blank", answer="maison", prompt="Ma ___"):
    return Question.objects.create(
        lesson=lesson, type=qtype, prompt=prompt, correct_answer=answer, difficulty=1
    )


def _answer_quiz(user, question, answer):
    session = QuizSession.objects.create(user=user, lesson=question.lesson, total_questions=1)
    return _client(user).post(
        f"/api/practice/quiz/{session.id}/answer/",
        {"question_id": question.id, "answer": answer},
        format="json",
    )


@pytest.mark.django_db
def test_quiz_wrong_answer_records_attempt(fr_user, lesson, theme):
    q = _question(lesson)
    resp = _answer_quiz(fr_user, q, "chat")
    assert resp.status_code == 200
    attempt = Attempt.objects.get()
    quiz_answer = QuizAnswer.objects.get()
    assert attempt.user == fr_user
    assert attempt.source == "lesson_quiz"
    assert attempt.source_ref == f"quiz_answer:{quiz_answer.id}"
    assert attempt.skill == "structures"
    assert attempt.is_correct is False
    assert attempt.score == 0.0
    assert attempt.prompt == "Ma ___"
    assert attempt.user_answer == "chat"
    assert attempt.expected_answer == "maison"
    assert list(attempt.points.all()) == [theme]


@pytest.mark.django_db
def test_quiz_right_answer_is_correct(fr_user, lesson):
    q = _question(lesson)
    _answer_quiz(fr_user, q, "maison")
    attempt = Attempt.objects.get()
    assert attempt.is_correct is True
    assert attempt.score == 1.0


@pytest.mark.django_db
def test_quiz_listen_question_is_listening_skill(fr_user, lesson):
    q = _question(lesson, qtype="listen")
    _answer_quiz(fr_user, q, "maison")
    assert Attempt.objects.get().skill == "listening"


@pytest.mark.django_db
def test_quiz_english_learner_records_nothing(en_user, lesson):
    q = _question(lesson)
    resp = _answer_quiz(en_user, q, "chat")
    assert resp.status_code == 200
    assert Attempt.objects.count() == 0


@pytest.mark.django_db
def test_quiz_response_unchanged_when_recording_fails(fr_user, lesson):
    q1 = _question(lesson, prompt="one ___")
    q2 = _question(lesson, prompt="two ___")
    expected = _answer_quiz(fr_user, q1, "chat")
    with patch(PATCH_TARGET, side_effect=RuntimeError("boom")):
        resp = _answer_quiz(fr_user, q2, "chat")
    assert resp.status_code == expected.status_code == 200
    assert resp.json() == expected.json()
    assert QuizAnswer.objects.filter(question=q2).count() == 1
    assert Attempt.objects.count() == 1


# ---- conjugation ----


@pytest.fixture
def conj_question(lesson):
    return Question.objects.create(
        lesson=lesson,
        type="conjugation",
        prompt="Conjugate manger (present, je)",
        correct_answer="mange",
        difficulty=1,
    )


def _check_conj(user, answer):
    return _client(user).post(
        "/api/progress/conjugation/check/",
        {"verb": "manger", "tense": "present", "subject": "je", "answer": answer},
        format="json",
    )


@pytest.mark.django_db
def test_conjugation_wrong_answer_records_attempt(fr_user, conj_question, theme):
    verb = MapPoint.objects.create(kind="word", key="word:manger", label_fr="manger")
    resp = _check_conj(fr_user, "mangez")
    assert resp.status_code == 200
    attempt = Attempt.objects.get()
    assert attempt.source == "conjugation"
    assert attempt.source_ref == f"mistake_entry:{MistakeEntry.objects.get().id}"
    assert attempt.skill == "structures"
    assert attempt.is_correct is False
    assert attempt.score == 0.0
    assert attempt.prompt == conj_question.prompt
    assert attempt.user_answer == "mangez"
    assert attempt.expected_answer == "mange"
    assert set(attempt.points.all()) == {theme, verb}


@pytest.mark.django_db
def test_conjugation_right_answer_is_correct(fr_user, conj_question):
    _check_conj(fr_user, "mange")
    attempt = Attempt.objects.get()
    assert attempt.source_ref.startswith("conjugation:")
    assert attempt.is_correct is True
    assert attempt.score == 1.0


@pytest.mark.django_db
def test_conjugation_english_learner_records_nothing(en_user, lesson):
    Question.objects.create(
        lesson=lesson,
        type="conjugation",
        prompt="Conjugate manger (present, je)",
        correct_answer="mange",
        difficulty=1,
        language="en",
    )
    resp = _check_conj(en_user, "mangez")
    assert resp.status_code == 200
    assert Attempt.objects.count() == 0


@pytest.mark.django_db
def test_conjugation_response_unchanged_when_recording_fails(fr_user, conj_question):
    expected = _check_conj(fr_user, "mangez")
    with patch(PATCH_TARGET, side_effect=RuntimeError("boom")):
        resp = _check_conj(fr_user, "mangez")
    assert resp.status_code == expected.status_code == 200
    assert resp.json() == expected.json()
    assert Attempt.objects.count() == 1


# ---- flashcards ----


@pytest.fixture
def vocab(lesson):
    return Vocabulary.objects.create(
        lesson=lesson,
        french="pomme",
        english="apple",
        pronunciation="/pom/",
        example_sentence="Je mange une pomme.",
        gender="f",
        part_of_speech="noun",
    )


def _card(user, vocab):
    return SRSCard.objects.create(user=user, vocabulary=vocab)


def _review(user, card, quality):
    return _client(user).post(
        "/api/progress/srs/review/", {"card_id": card.id, "quality": quality}, format="json"
    )


@pytest.mark.django_db
def test_flashcard_wrong_review_records_attempt(fr_user, vocab, theme):
    word = MapPoint.objects.create(kind="word", key="word:pomme", label_fr="pomme")
    card = _card(fr_user, vocab)
    resp = _review(fr_user, card, 2)
    assert resp.status_code == 200
    attempt = Attempt.objects.get()
    assert attempt.source == "flashcard"
    assert attempt.source_ref.startswith("srs_review:")
    assert attempt.skill == "structures"
    assert attempt.is_correct is False
    assert attempt.score == pytest.approx(0.4)
    assert attempt.prompt == "pomme"
    assert attempt.expected_answer == "apple"
    assert set(attempt.points.all()) == {word, theme}


@pytest.mark.django_db
def test_flashcard_right_review_is_correct(fr_user, vocab):
    card = _card(fr_user, vocab)
    _review(fr_user, card, 5)
    attempt = Attempt.objects.get()
    assert attempt.is_correct is True
    assert attempt.score == 1.0


@pytest.mark.django_db
def test_flashcard_quality_three_is_correct(fr_user, vocab):
    _review(fr_user, _card(fr_user, vocab), 3)
    assert Attempt.objects.get().is_correct is True


@pytest.mark.django_db
def test_flashcard_english_learner_records_nothing(en_user, vocab):
    resp = _review(en_user, _card(en_user, vocab), 2)
    assert resp.status_code == 200
    assert Attempt.objects.count() == 0


@pytest.mark.django_db
def test_flashcard_response_unchanged_when_recording_fails(fr_user, vocab):
    card1 = _card(fr_user, vocab)
    other = Vocabulary.objects.create(
        lesson=vocab.lesson,
        french="poire",
        english="apple",
        pronunciation="/pom/",
        example_sentence="Je mange une pomme.",
        gender="f",
        part_of_speech="noun",
    )
    card2 = _card(fr_user, other)
    expected = _review(fr_user, card1, 2).json()
    with patch(PATCH_TARGET, side_effect=RuntimeError("boom")):
        resp = _review(fr_user, card2, 2)
    body = resp.json()
    assert resp.status_code == 200
    # ids, the vocabulary text and the next review timestamp differ between the two cards
    volatile = {"id", "french", "next_review_at", "answer"}
    assert {k: v for k, v in body.items() if k not in volatile} == {
        k: v for k, v in expected.items() if k not in volatile
    }
    assert Attempt.objects.count() == 1
