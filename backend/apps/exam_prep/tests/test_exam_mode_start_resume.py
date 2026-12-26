import json
from datetime import timedelta
from unittest.mock import patch

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from apps.exam_prep.exam_mode import time_for
from apps.exam_prep.models import ExamExercise, ExamResponse, ExamSession
from apps.media.models import AudioClip
from services.tts.keys import clip_cache_key
from tests.factories import UserFactory

pytestmark = pytest.mark.django_db

HIDDEN = ("correct_answer", "explanation", "passage_fr", "text_en")
START = "/api/exam-prep/sessions/start/"


def _questions(n):
    return [
        {
            "prompt": f"Q{i}",
            "options": ["a", "b", "c"],
            "correct_answer": "a",
            "explanation": "because",
        }
        for i in range(n)
    ]


def _ce(level="A1", n=2, order=0, language="fr"):
    return ExamExercise.objects.create(
        section="CE",
        cefr_level=level,
        title=f"CE {level}",
        order=order,
        language=language,
        instructions_fr="Lis.",
        content={"text_fr": f"Texte {level}", "text_en": "Text", "questions": _questions(n)},
    )


def _co(level="A1", n=2, order=0, language="fr"):
    return ExamExercise.objects.create(
        section="CO",
        cefr_level=level,
        title=f"CO {level}",
        order=order,
        language=language,
        instructions_fr="Ecoute.",
        content={"passage_fr": f"Passage {level}", "questions": _questions(n)},
    )


def _clip(text, name):
    return AudioClip.objects.create(
        text_content=text,
        audio_file=f"audio/{name}.mp3",
        language="fr",
        provider="gtts",
        cache_key=clip_cache_key(text, "fr", "gtts"),
    )


@pytest.fixture
def user():
    return UserFactory(target_language="fr")


@pytest.fixture
def client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


def _start(client, section="CE", kind="exam_short"):
    return client.post(START, {"section": section, "kind": kind}, format="json")


def test_exam_start_creates_mock_session_with_deadline(client):
    _ce("A1", 2)
    _ce("B1", 2)
    r = _start(client)
    assert r.status_code == 201
    body = r.json()
    session = ExamSession.objects.get(pk=body["session_id"])
    assert session.kind == "exam_short"
    assert session.mode == "mock"
    assert session.cefr_level == ""
    assert session.max_score == len(session.drawn) == 4
    expected = time_for("CE", session.drawn)
    assert session.time_limit_seconds == expected
    assert abs((session.deadline_at - session.started_at).total_seconds() - expected) < 2
    assert body["position"] == 0
    assert body["kind"] == "exam_short"
    assert body["server_now"]
    assert body["deadline_at"]
    assert [e["cefr_level"] for e in body["exercises"]] == ["A1", "B1"]


def test_exam_payloads_never_carry_answers_or_transcripts(client, user):
    for section, make in (("CE", _ce), ("CO", _co)):
        make("A1", 2)
        make("B1", 2)
    _clip("Passage A1", "a1")
    _clip("Passage B1", "b1")
    for section in ("CE", "CO"):
        start = _start(client, section)
        assert start.status_code == 201
        resume = client.get(f"/api/exam-prep/sessions/{start.json()['session_id']}/resume/")
        assert resume.status_code == 200
        for body in (start.json(), resume.json()):
            text = json.dumps(body)
            for key in HIDDEN:
                assert key not in text
            for ex in body["exercises"]:
                for q in ex["content"]["questions"]:
                    assert set(q) == {"prompt", "options"}
        if section == "CE":
            assert start.json()["exercises"][0]["content"]["text_fr"] == "Texte A1"


def test_exam_payload_keeps_only_what_the_learner_may_see(client):
    """An allowlist: a content key added later stays on the server until it is allowed."""
    for make in (_ce, _co):
        ex = make("A1", 2)
        ex.content["answer_key"] = "a, a"
        ex.content["audio_url"] = "http://elsewhere/raw.mp3"
        ex.content["questions"][0]["hint"] = "the first one"
        ex.save(update_fields=["content"])
    _clip("Passage A1", "clip-a1")
    for section, allowed in (("CE", {"text_fr", "questions"}), ("CO", {"audio_url", "questions"})):
        start = _start(client, section)
        assert start.status_code == 201
        resume = client.get(f"/api/exam-prep/sessions/{start.json()['session_id']}/resume/")
        for body in (start.json(), resume.json()):
            (ex,) = body["exercises"]
            assert set(ex["content"]) == allowed
            assert "answer_key" not in json.dumps(body)
            assert "hint" not in json.dumps(body)
            for q in ex["content"]["questions"]:
                assert set(q) == {"prompt", "options"}
            if section == "CO":
                assert ex["content"]["audio_url"].endswith("clip-a1.mp3")


@patch("services.tts.service._synthesize")
def test_co_start_refuses_without_cached_audio(synth, client):
    _co("A1")
    r = _start(client, "CO")
    assert r.status_code == 409
    assert r.json()["code"] == "audio_not_ready"
    synth.assert_not_called()
    assert not ExamSession.objects.exists()


def test_co_start_uses_cached_audio_urls(client):
    _co("A1")
    _co("B2")
    _clip("Passage A1", "clip-a1")
    _clip("Passage B2", "clip-b2")
    r = _start(client, "CO")
    assert r.status_code == 201
    urls = [e["content"]["audio_url"] for e in r.json()["exercises"]]
    assert urls[0].endswith("clip-a1.mp3")
    assert urls[1].endswith("clip-b2.mp3")


def test_co_start_draws_among_the_passages_with_a_clip(client):
    ready = _co("A1", order=1)
    for order in (0, 2, 3):
        other = _co("A1", order=order)
        other.content["passage_fr"] = f"Sans enregistrement {order}"
        other.save()
    top = _co("B2")
    _clip("Passage A1", "clip-a1")
    _clip("Passage B2", "clip-b2")
    for _ in range(5):
        r = _start(client, "CO")
        assert r.status_code == 201
        assert [e["id"] for e in r.json()["exercises"]] == [ready.id, top.id]


def test_co_start_looks_the_clips_up_in_one_query(client):
    for level in ("A1", "A2", "B1"):
        for order in range(3):
            ex = _co(level, order=order)
            ex.content["passage_fr"] = f"Passage {level} {order}"
            ex.save()
            _clip(f"Passage {level} {order}", f"{level}-{order}")
    AudioClip.objects.update(last_used_at=timezone.now() - timedelta(days=60))
    with CaptureQueriesContext(connection) as queries:
        assert _start(client, "CO").status_code == 201
    clips = [q["sql"] for q in queries if '"media_audio_clips"' in q["sql"]]
    assert [sql.split()[0] for sql in clips] == ["SELECT", "UPDATE"]


def test_co_start_refuses_when_a_level_has_no_passage_with_a_clip(client):
    _co("A1")
    _co("B2")
    _clip("Passage A1", "clip-a1")
    r = _start(client, "CO")
    assert (r.status_code, r.json()["code"]) == (409, "audio_not_ready")


def test_exam_start_is_french_only():
    en = UserFactory(target_language="en")
    c = APIClient()
    c.force_authenticate(en)
    _ce("A1", language="en")
    r = _start(c)
    assert r.status_code == 403
    assert r.json()["code"] == "french_only"


def test_practice_start_unchanged(client):
    _ce("A1", 2)
    r = client.post(START, {"section": "CE", "cefr_level": "A1"}, format="json")
    assert r.status_code == 201
    assert r.json()["exercises"][0]["content"]["questions"][0]["correct_answer"] == "a"
    assert ExamSession.objects.get().kind == "practice"


def test_practice_start_still_needs_a_level(client):
    r = client.post(START, {"section": "CE"}, format="json")
    assert r.status_code == 400


def test_exam_start_rejects_speaking(client):
    r = _start(client, "EO")
    assert r.status_code == 400
    assert r.json()["code"] == "section_not_supported"


def test_exam_start_404_when_nothing_to_draw(client):
    ExamExercise.objects.create(
        section="CE", cefr_level="A1", title="empty", language="fr", content={"questions": []}
    )
    r = _start(client)
    assert r.status_code == 404
    assert not ExamSession.objects.exists()


def test_resume_returns_position_deadline_and_no_answers(client):
    _ce("A1", 2)
    _ce("B1", 2)
    start = _start(client).json()
    session = ExamSession.objects.get(pk=start["session_id"])
    for d in session.drawn[:2]:
        ExamResponse.objects.create(
            session=session,
            exercise_id=d["exercise_id"],
            question_index=d["question_index"],
            user_answer="b",
        )
    session.position = 2
    session.save(update_fields=["position"])

    r = client.get(f"/api/exam-prep/sessions/{session.id}/resume/")
    assert r.status_code == 200
    body = r.json()
    assert body["position"] == 2
    assert body["deadline_at"] == start["deadline_at"]
    assert body["server_now"]
    first = session.drawn[0]["exercise_id"]
    assert body["answers"] == {f"{first}:0": "b", f"{first}:1": "b"}
    text = json.dumps(body)
    for key in HIDDEN:
        assert key not in text


def test_resume_other_users_session_is_404(client):
    _ce("A1", 2)
    sid = _start(client).json()["session_id"]
    other = APIClient()
    other.force_authenticate(UserFactory(target_language="fr"))
    assert other.get(f"/api/exam-prep/sessions/{sid}/resume/").status_code == 404


def test_resume_practice_session_is_400(client, user):
    s = ExamSession.objects.create(user=user, section="CE", cefr_level="A1")
    r = client.get(f"/api/exam-prep/sessions/{s.id}/resume/")
    assert r.status_code == 400
    assert r.json()["code"] == "not_exam"


def test_resume_keeps_audio_of_exercises_whose_clip_remains(client):
    _co("A1")
    _co("B2")
    _clip("Passage A1", "clip-a1")
    b2 = _clip("Passage B2", "clip-b2")
    sid = _start(client, "CO").json()["session_id"]
    b2.delete()
    r = client.get(f"/api/exam-prep/sessions/{sid}/resume/")
    assert r.status_code == 200
    urls = [e["content"]["audio_url"] for e in r.json()["exercises"]]
    assert urls[0].endswith("clip-a1.mp3")
    assert urls[1] == ""
