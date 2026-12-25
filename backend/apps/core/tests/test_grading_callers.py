"""Characterisation of answer grading at every place that checks a typed answer.

Typed grammar answers (drills, and Today or review items on a grammar point) have their
own rule and table in test_grammar_answers.py.

Each caller is driven through its own entry point (an endpoint, or the function the
caller uses), so the table below pins what a learner sees today, including the cases
where the callers disagree. A change to any column is a learner-visible change.
"""

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.bot.handlers.quiz import record_answer
from apps.content.models import Lesson, Question, Topic, Vocabulary
from apps.core.sessions.today import check_answer
from apps.exam_prep.models import ExamExercise, ExamSession
from apps.media.models import AudioClip
from apps.practice.models import QuizSession

User = get_user_model()

NFD_PARLE = "parle\u0301"  # "parle" + combining acute: the same letters, decomposed

# given, expected, then the result for: practice quiz (web), conjugation drill,
# exam reading/listening, Telegram quiz, Today/review/follow-up items.
CASES = [
    ("mange", "mange", True, True, True, True, True),
    ("Mange", "mange", True, True, True, True, True),
    ("  mange  ", "mange", True, True, True, True, True),
    ("chat", "chien", False, False, False, False, False),
    ("et", "ou", False, False, False, False, False),
    # Accents: only the practice quiz forgives them.
    ("parle", "parlé", True, False, False, False, False),
    ("ou", "où", True, False, False, False, False),
    ("recois", "reçois", True, False, False, False, False),
    # One-letter typos on 4+ letters: only the practice quiz forgives them, even when
    # the typo is a different conjugated form.
    ("mange", "manges", True, False, False, False, False),
    ("mangez", "mange", True, False, False, False, False),
    # Two blanks: only typed grammar answers take them without the comma (#309).
    ("ne pas", "ne, pas", True, False, False, False, False),
    # A leading article: only the practice quiz drops it.
    ("la réunion", "réunion", True, False, False, False, False),
    # Typing differences that normalisation folds (Today) or the typo rule happens to
    # cover (practice quiz). The conjugation drill folds all but the final punctuation.
    ("j\u2019ai", "j'ai", True, True, False, False, True),
    ("Il pleut.", "il pleut", True, False, False, False, True),
    ("il pleut !", "il pleut", False, False, False, False, True),
    ("il  pleut", "il pleut", True, True, False, False, True),
    (NFD_PARLE, "parlé", True, True, False, False, True),
]
IDS = [f"{given!r}-vs-{expected!r}" for given, expected, *_ in CASES]


@pytest.fixture
def learner(db):
    return User.objects.create_user(
        username="grader", email="grader@example.com", password="pw12345!x"
    )


@pytest.fixture
def client(learner):
    api = APIClient()
    api.force_authenticate(user=learner)
    return api


@pytest.fixture
def lesson(db):
    topic = Topic.objects.create(
        name_fr="Verbes", name_en="Verbs", description="", icon="pen", order=1, difficulty_level=1
    )
    return Lesson.objects.create(
        topic=topic, type="grammar", title="Drills", content={}, order=1, difficulty=1
    )


def _question(lesson, expected, type_="translate", prompt="Translate this"):
    return Question.objects.create(
        lesson=lesson,
        type=type_,
        prompt=prompt,
        correct_answer=expected,
        wrong_answers=[],
        explanation="",
        difficulty=1,
    )


@pytest.mark.django_db
@pytest.mark.parametrize("given,expected,practice,_c,_e,_b,_t", CASES, ids=IDS)
def test_practice_quiz(client, learner, lesson, given, expected, practice, _c, _e, _b, _t):
    question = _question(lesson, expected)
    session = QuizSession.objects.create(user=learner, lesson=lesson, total_questions=1)
    response = client.post(
        f"/api/practice/quiz/{session.id}/answer/",
        {"question_id": question.id, "answer": given},
        format="json",
    )
    assert response.status_code == 200
    assert response.data["is_correct"] is practice


@pytest.mark.django_db
@pytest.mark.parametrize("given,expected,_p,conjugation,_e,_b,_t", CASES, ids=IDS)
def test_conjugation_drill(client, lesson, given, expected, _p, conjugation, _e, _b, _t):
    _question(lesson, expected, type_="conjugation", prompt="Conjugate parler (present, je)")
    response = client.post(
        "/api/progress/conjugation/check/",
        {"verb": "parler", "tense": "present", "subject": "je", "answer": given},
        format="json",
    )
    assert response.status_code == 200
    assert response.data["is_correct"] is conjugation


@pytest.mark.django_db
@pytest.mark.parametrize("given,expected,_p,_c,exam,_b,_t", CASES, ids=IDS)
def test_exam_reading(client, learner, given, expected, _p, _c, exam, _b, _t):
    exercise = ExamExercise.objects.create(
        section="CE",
        cefr_level="B1",
        title="ce",
        content={"questions": [{"prompt": "q", "options": [expected], "correct_answer": expected}]},
    )
    session = ExamSession.objects.create(user=learner, section="CE", cefr_level="B1", max_score=1)
    response = client.post(
        f"/api/exam-prep/sessions/{session.id}/respond/",
        {"exercise_id": exercise.id, "question_index": 0, "answer": given},
        format="json",
    )
    assert response.status_code == 200
    assert response.data["is_correct"] is exam


@pytest.mark.django_db
@pytest.mark.parametrize("given,expected,_p,_c,_e,bot,_t", CASES, ids=IDS)
def test_telegram_quiz(learner, lesson, given, expected, _p, _c, _e, bot, _t):
    question = _question(lesson, expected)
    session = QuizSession.objects.create(user=learner, lesson=lesson, total_questions=1)
    assert record_answer(session, question, given).is_correct is bot


@pytest.mark.parametrize("given,expected,_p,_c,_e,_b,today", CASES, ids=IDS)
def test_today_items(given, expected, _p, _c, _e, _b, today):
    item = {"id": "i1", "kind": "short", "prompt": "p", "correct": expected}
    assert check_answer(item, given) is today


@pytest.mark.django_db
@pytest.mark.parametrize(
    "given,right",
    [("Je reçois.", True), ("je  reçois", True), ("je recois", False), ("je re\u00e7ois !", True)],
)
def test_dictation(client, lesson, given, right):
    """Dictation compares word by word, and accents count."""
    Vocabulary.objects.create(
        lesson=lesson, french="recevoir", english="to receive", example_sentence="Je reçois"
    )
    clip = AudioClip.objects.create(text_content="Je reçois", audio_file="x.mp3")
    response = client.post(
        "/api/media/dictation/check/", {"audio_clip_id": clip.id, "user_text": given}, format="json"
    )
    assert response.status_code == 200
    assert (response.data["accuracy"] >= 0.9) is right
