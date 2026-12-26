import json
from unittest.mock import MagicMock, patch

import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from apps.content.models import Lesson, Topic, Vocabulary
from apps.core.models import Attempt, MapPoint
from apps.exam_prep.models import ExamExercise, ExamResponse, ExamSession
from apps.exam_prep.tasks import grade_response
from apps.grammar.models import (
    GrammarAnswer,
    GrammarCategory,
    GrammarDrillItem,
    GrammarSession,
    GrammarTopic,
)
from apps.media.models import AudioClip, PronunciationAttempt

User = get_user_model()

PATCH_TARGET = "apps.core.attempts.record_attempt"


def _make_user(lang, name="ro"):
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


# ---- grammar drill ----


@pytest.fixture
def grammar_topic(db):
    category = GrammarCategory.objects.create(name="Verbes", slug="verbes")
    return GrammarTopic.objects.create(
        category=category, title="Le passe compose", slug="passe-compose", explanation="x"
    )


@pytest.fixture
def grammar_point(grammar_topic):
    return MapPoint.objects.create(
        kind="grammar",
        key="grammar:passe-compose",
        label_fr="Le passe compose",
        grammar_topic=grammar_topic,
    )


@pytest.fixture
def drill(grammar_topic):
    return GrammarDrillItem.objects.create(
        topic=grammar_topic, prompt="J'___ mange", correct_answer="ai"
    )


def _drill_answer(user, drill_id, answer="ai"):
    session = GrammarSession.objects.create(user=user)
    return _client(user).post(
        f"/api/grammar/sessions/{session.id}/answer/",
        {"drill_item_id": drill_id, "user_answer": answer},
        format="json",
    )


@pytest.mark.django_db
def test_drill_answer_records_attempt(fr_user, drill, grammar_point):
    resp = _drill_answer(fr_user, drill.id, answer="as")
    assert resp.status_code == 200
    attempt = Attempt.objects.get()
    answer = GrammarAnswer.objects.get()
    assert attempt.user == fr_user
    assert attempt.source == "grammar_drill"
    assert attempt.source_ref == f"grammar_answer:{answer.id}"
    assert attempt.skill == "structures"
    assert attempt.is_correct is False
    assert attempt.score == 0.0
    assert attempt.prompt == "J'___ mange"
    assert attempt.user_answer == "as"
    assert attempt.expected_answer == "ai"
    assert list(attempt.points.all()) == [grammar_point]


@pytest.mark.django_db
def test_drill_right_answer_is_correct(fr_user, drill):
    _drill_answer(fr_user, drill.id)
    attempt = Attempt.objects.get()
    assert attempt.is_correct is True
    assert attempt.score == 1.0


@pytest.mark.django_db
def test_drill_missing_item_is_not_found_and_records_nothing(fr_user):
    """The server checks the answer, so an item that is gone cannot be answered."""
    assert _drill_answer(fr_user, 99999).status_code == 404
    assert not Attempt.objects.exists()


@pytest.mark.django_db
def test_drill_english_learner_records_nothing(en_user, drill):
    resp = _drill_answer(en_user, drill.id)
    assert resp.status_code == 200
    assert Attempt.objects.count() == 0


@pytest.mark.django_db
def test_drill_response_unchanged_when_recording_fails(fr_user, drill):
    expected = _drill_answer(fr_user, drill.id)
    with patch(PATCH_TARGET, side_effect=RuntimeError("boom")):
        resp = _drill_answer(fr_user, drill.id)
    assert resp.status_code == expected.status_code == 200
    assert resp.json()["ok"] is True
    assert GrammarAnswer.objects.count() == 2
    assert Attempt.objects.count() == 1


# ---- dictation ----


@pytest.fixture
def clip(db):
    topic = Topic.objects.create(name_fr="T", name_en="T", order=1, difficulty_level=1)
    lesson = Lesson.objects.create(topic=topic, type="vocab", title="L", order=1, difficulty=1)
    Vocabulary.objects.create(
        lesson=lesson, french="monde", english="world", example_sentence="Bonjour monde"
    )
    return AudioClip.objects.create(
        text_content="Bonjour monde", audio_file="audio/x.mp3", language="fr"
    )


def _dictation(user, clip, text):
    return _client(user).post(
        "/api/media/dictation/check/",
        {"audio_clip_id": clip.id, "user_text": text},
        format="json",
    )


@pytest.mark.django_db
def test_dictation_records_attempt(fr_user, clip):
    word = MapPoint.objects.create(kind="word", key="word:monde", label_fr="monde")
    resp = _dictation(fr_user, clip, "Bonjour mond")
    assert resp.status_code == 200
    attempt = Attempt.objects.get()
    accuracy = resp.json()["accuracy"]
    assert attempt.source == "dictation"
    assert attempt.source_ref.startswith("dictation:")
    assert attempt.skill == "listening"
    assert attempt.is_correct is (accuracy >= 0.9)
    assert attempt.score == pytest.approx(accuracy)
    assert attempt.user_answer == "Bonjour mond"
    assert attempt.expected_answer == "Bonjour monde"
    assert word in attempt.points.all()


@pytest.mark.django_db
def test_dictation_wrong_tags_only_missed_words(fr_user, clip):
    bonjour = MapPoint.objects.create(kind="word", key="word:bonjour", label_fr="bonjour")
    monde = MapPoint.objects.create(kind="word", key="word:monde", label_fr="monde")
    _dictation(fr_user, clip, "Bonjour mond")
    attempt = Attempt.objects.get()
    assert attempt.is_correct is False
    assert list(attempt.points.all()) == [monde]
    assert bonjour not in attempt.points.all()


@pytest.mark.django_db
def test_dictation_perfect_is_correct(fr_user, clip):
    _dictation(fr_user, clip, "Bonjour monde")
    attempt = Attempt.objects.get()
    assert attempt.is_correct is True
    assert attempt.score == 1.0


@pytest.mark.django_db
def test_dictation_english_learner_records_nothing(en_user, clip):
    resp = _dictation(en_user, clip, "Bonjour monde")
    assert resp.status_code == 200
    assert Attempt.objects.count() == 0


@pytest.mark.django_db
def test_dictation_response_unchanged_when_recording_fails(fr_user, clip):
    expected = _dictation(fr_user, clip, "Bonjour monde")
    with patch(PATCH_TARGET, side_effect=RuntimeError("boom")):
        resp = _dictation(fr_user, clip, "Bonjour monde")
    assert resp.status_code == expected.status_code == 200
    # The same clip on the same day earns its XP once.
    assert resp.json() == {**expected.json(), "xp_earned": 0}
    assert Attempt.objects.count() == 1


# ---- pronunciation ----


def _pronounce(user, expected_text="Bonjour", heard="bonjour"):
    audio = SimpleUploadedFile("t.webm", b"fake audio data", content_type="audio/webm")
    with patch("apps.media.views.GroqWhisperProvider") as stt_cls:
        stt_cls.return_value.transcribe.return_value = MagicMock(
            transcription=heard, provider="groq_whisper", language="fr"
        )
        return _client(user).post(
            "/api/media/pronunciation/check/",
            {"audio": audio, "expected_text": expected_text},
            format="multipart",
        )


@pytest.mark.django_db
def test_pronunciation_records_attempt(fr_user):
    word = MapPoint.objects.create(kind="word", key="word:bonjour", label_fr="bonjour")
    resp = _pronounce(fr_user)
    assert resp.status_code == 200
    attempt = Attempt.objects.get()
    row = PronunciationAttempt.objects.get()
    assert attempt.source == "pronunciation"
    assert attempt.source_ref == f"pronunciation:{row.id}"
    assert attempt.skill == "speaking"
    assert attempt.is_correct is True
    assert attempt.score == 1.0
    assert attempt.user_answer == "bonjour"
    assert attempt.expected_answer == "Bonjour"
    assert list(attempt.points.all()) == [word]


@pytest.mark.django_db
def test_pronunciation_poor_is_incorrect(fr_user):
    _pronounce(fr_user, expected_text="Bonjour le monde", heard="bonjour")
    attempt = Attempt.objects.get()
    assert attempt.is_correct is False
    assert attempt.score < 0.9


@pytest.mark.django_db
def test_pronunciation_wrong_tags_only_missed_words(fr_user):
    bonjour = MapPoint.objects.create(kind="word", key="word:bonjour", label_fr="bonjour")
    monde = MapPoint.objects.create(kind="word", key="word:monde", label_fr="monde")
    _pronounce(fr_user, expected_text="Bonjour monde", heard="bonjour")
    attempt = Attempt.objects.get()
    assert attempt.is_correct is False
    assert list(attempt.points.all()) == [monde]
    assert bonjour not in attempt.points.all()


@pytest.mark.django_db
def test_pronunciation_english_learner_records_nothing(en_user):
    resp = _pronounce(en_user)
    assert resp.status_code == 200
    assert Attempt.objects.count() == 0


@pytest.mark.django_db
def test_pronunciation_response_unchanged_when_recording_fails(fr_user):
    expected = _pronounce(fr_user)
    with patch(PATCH_TARGET, side_effect=RuntimeError("boom")):
        resp = _pronounce(fr_user)
    assert resp.status_code == expected.status_code == 200
    body = {k: v for k, v in resp.json().items() if k not in {"id", "created_at", "audio_file"}}
    ref = {k: v for k, v in expected.json().items() if k not in {"id", "created_at", "audio_file"}}
    assert body == ref
    assert PronunciationAttempt.objects.count() == 2
    assert Attempt.objects.count() == 1


# ---- exam ----


def _exam(user, section, content=None):
    exercise = ExamExercise.objects.create(
        section=section,
        cefr_level="B2",
        title=f"{section} ex",
        content=content or {},
        language="fr",
    )
    session = ExamSession.objects.create(user=user, section=section, cefr_level="B2")
    return exercise, session


def _respond(user, session, exercise, answer, index=0):
    return _client(user).post(
        f"/api/exam-prep/sessions/{session.id}/respond/",
        {"exercise_id": exercise.id, "question_index": index, "answer": answer},
        format="json",
    )


MCQ = {"questions": [{"prompt": "q", "correct_answer": "a", "explanation": "e"}]}


@pytest.mark.django_db
@pytest.mark.parametrize("section,skill", [("CO", "listening"), ("CE", "reading")])
def test_exam_mcq_records_attempt(fr_user, section, skill):
    exercise, session = _exam(fr_user, section, MCQ)
    resp = _respond(fr_user, session, exercise, "b")
    assert resp.status_code == 200
    attempt = Attempt.objects.get()
    row = ExamResponse.objects.get()
    assert attempt.source == "exam"
    assert attempt.source_ref == f"exam_response:{row.id}"
    assert attempt.skill == skill
    assert attempt.is_correct is False
    assert attempt.score == 0.0
    assert attempt.prompt == "q"
    assert attempt.user_answer == "b"
    assert attempt.points.count() == 0


@pytest.mark.django_db
def test_exam_mcq_reanswer_keeps_one_attempt(fr_user):
    exercise, session = _exam(fr_user, "CE", MCQ)
    _respond(fr_user, session, exercise, "b")
    _respond(fr_user, session, exercise, "a")
    assert ExamResponse.objects.count() == 1
    attempt = Attempt.objects.get()
    assert attempt.is_correct is False


@pytest.mark.django_db
def test_exam_mcq_correct(fr_user):
    exercise, session = _exam(fr_user, "CE", MCQ)
    _respond(fr_user, session, exercise, "a")
    attempt = Attempt.objects.get()
    assert attempt.is_correct is True
    assert attempt.score == 1.0


@pytest.mark.django_db
def test_exam_english_learner_records_nothing(en_user):
    exercise = ExamExercise.objects.create(
        section="CE", cefr_level="B2", title="t", content=MCQ, language="en"
    )
    session = ExamSession.objects.create(user=en_user, section="CE", cefr_level="B2")
    resp = _respond(en_user, session, exercise, "a")
    assert resp.status_code == 200
    assert Attempt.objects.count() == 0


@pytest.mark.django_db
def test_exam_response_unchanged_when_recording_fails(fr_user):
    exercise, session = _exam(fr_user, "CE", MCQ)
    expected = _respond(fr_user, session, exercise, "b")
    # Another session: a repeat in the same one records nothing anyway.
    other = ExamSession.objects.create(user=fr_user, section="CE", cefr_level=session.cefr_level)
    with patch(PATCH_TARGET, side_effect=RuntimeError("boom")) as record:
        resp = _respond(fr_user, other, exercise, "b", index=0)
    record.assert_called_once()
    assert resp.status_code == expected.status_code == 200
    body = {k: v for k, v in resp.json().items() if k != "id"}
    ref = {k: v for k, v in expected.json().items() if k != "id"}
    assert body == ref
    assert Attempt.objects.count() == 1


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("section,skill", [("EE", "writing"), ("EO", "speaking")])
def test_exam_free_response_is_ungraded_then_graded(fr_user, section, skill):
    exercise, session = _exam(fr_user, section, {"prompt_fr": "Ecrivez."})
    with patch("apps.exam_prep.tasks.grade_response.apply_async"):
        resp = _respond(fr_user, session, exercise, "Mon texte")
    assert resp.status_code == 202
    row = ExamResponse.objects.get()
    attempt = Attempt.objects.get()
    assert attempt.source_ref == f"exam_response:{row.id}"
    assert attempt.skill == skill
    assert attempt.is_correct is None
    assert attempt.score is None

    payload = {"score": 14, "max_score": 20, "feedback_en": "ok", "feedback_fr": "ok"}
    with patch("apps.exam_prep.tasks.create_llm_router") as router:
        router.return_value.generate.return_value = MagicMock(content=json.dumps(payload))
        grade_response(row.id)
    assert Attempt.objects.count() == 1
    attempt.refresh_from_db()
    assert attempt.is_correct is True
    assert attempt.score == pytest.approx(0.7)


@pytest.mark.django_db(transaction=True)
def test_exam_low_grade_is_incorrect(fr_user):
    exercise, session = _exam(fr_user, "EE", {"prompt_fr": "Ecrivez."})
    with patch("apps.exam_prep.tasks.grade_response.apply_async"):
        _respond(fr_user, session, exercise, "Mon texte")
    row = ExamResponse.objects.get()
    payload = {"score": 4, "max_score": 20}
    with patch("apps.exam_prep.tasks.create_llm_router") as router:
        router.return_value.generate.return_value = MagicMock(content=json.dumps(payload))
        grade_response(row.id)
    attempt = Attempt.objects.get()
    assert attempt.is_correct is False
    assert attempt.score == pytest.approx(0.2)


@pytest.mark.django_db(transaction=True)
def test_exam_free_response_reanswer_keeps_one_attempt(fr_user):
    exercise, session = _exam(fr_user, "EE", {"prompt_fr": "Ecrivez."})
    with patch("apps.exam_prep.tasks.grade_response.apply_async"):
        _respond(fr_user, session, exercise, "un")
        _respond(fr_user, session, exercise, "deux")
    assert Attempt.objects.count() == 1


@pytest.mark.django_db
def test_grading_failure_in_recording_does_not_break_grading(fr_user):
    exercise, session = _exam(fr_user, "EE", {"prompt_fr": "Ecrivez."})
    row = ExamResponse.objects.create(
        session=session,
        exercise=exercise,
        user_answer="x",
        score=0,
        max_score=20,
        grading_status=ExamResponse.GRADING_PENDING,
    )
    payload = {"score": 14}
    with (
        patch("apps.exam_prep.tasks.create_llm_router") as router,
        patch(PATCH_TARGET, side_effect=RuntimeError("boom")),
    ):
        router.return_value.generate.return_value = MagicMock(content=json.dumps(payload))
        result = grade_response(row.id)
    assert result["score"] == 14
    row.refresh_from_db()
    assert row.grading_status == ExamResponse.GRADING_DONE
