"""Exam mode: the clock in the API, the hub and the cleanup task."""

from datetime import timedelta
from unittest import mock

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.exam_prep.exam_mode import time_used_seconds
from apps.exam_prep.models import ExamExercise, ExamResponse, ExamSession
from apps.exam_prep.tasks import close_expired_exam_sessions
from apps.media.models import AudioClip
from services.tts.keys import clip_cache_key
from tests.factories import UserFactory

pytestmark = pytest.mark.django_db

START = "/api/exam-prep/sessions/start/"
HUB = "/api/exam-prep/hub/"


def _url(session_id, action):
    return f"/api/exam-prep/sessions/{session_id}/{action}/"


def _exercise(section):
    content = {
        "questions": [
            {"prompt": f"Q{i}", "options": ["a", "b"], "correct_answer": "a"} for i in range(2)
        ]
    }
    content["passage_fr" if section == "CO" else "text_fr"] = "Texte"
    return ExamExercise.objects.create(
        section=section, cefr_level="A1", title=f"{section} A1", language="fr", content=content
    )


@pytest.fixture
def user():
    return UserFactory(target_language="fr")


@pytest.fixture
def client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


@pytest.fixture
def exercises():
    """A CE and a CO exercise, the CO one with a cached clip (no TTS call)."""
    ce, co = _exercise("CE"), _exercise("CO")
    AudioClip.objects.create(
        text_content="Texte",
        audio_file="audio/clock.mp3",
        language="fr",
        provider="gtts",
        cache_key=clip_cache_key("Texte", "fr", "gtts"),
    )
    return {"CE": ce, "CO": co}


def _start(client, section="CE", **extra):
    r = client.post(START, {"section": section, "kind": "exam_short", **extra}, format="json")
    assert r.status_code == 201
    return r.json()


def _session(body):
    return ExamSession.objects.get(pk=body["session_id"])


def _shift(session_id, delta):
    """Move a session's whole clock into the past, as if that much time had gone by."""
    s = ExamSession.objects.get(pk=session_id)
    for name in ("started_at", "deadline_at", "paused_at", "last_activity_at"):
        value = getattr(s, name)
        if value is not None:
            ExamSession.objects.filter(pk=s.pk).update(**{name: value - delta})


def _answer(client, body, index=0):
    d = body["drawn"][index]
    return client.post(_url(body["session_id"], "respond"), {**d, "answer": "a"}, format="json")


def test_start_untimed_has_no_deadline(client, exercises):
    body = _start(client, timed=False)
    assert body["deadline_at"] is None
    assert body["timed"] is False
    assert body["remaining_seconds"] is None
    session = _session(body)
    assert session.deadline_at is None
    assert session.timed is False
    assert session.time_limit_seconds == 180


def test_start_timed_default(client, exercises):
    body = _start(client)
    session = _session(body)
    assert body["timed"] is True
    assert body["paused"] is False
    assert body["paused_at"] is None
    assert body["pause_count"] == 0
    assert body["started_at"]
    assert body["server_now"]
    assert body["deadline_at"]
    # Whole seconds left, so the call's own time may have taken one off.
    assert body["remaining_seconds"] in (session.time_limit_seconds - 1, session.time_limit_seconds)
    # The call's own time may have added one.
    assert body["elapsed_seconds"] in (0, 1)
    assert session.last_activity_at is not None


def test_start_closes_unfinished_same_section_only(client, exercises):
    ce = _start(client, "CE")
    co = _start(client, "CO")
    _start(client, "CE")
    assert _session(ce).completed_at is not None
    assert _session(co).completed_at is None


@pytest.mark.parametrize("how", ["paused", "untimed"])
def test_start_closes_a_paused_or_untimed_exam_of_the_section(client, user, exercises, how):
    old = _start(client, timed=how != "untimed")
    if how == "paused":
        assert client.post(_url(old["session_id"], "pause")).status_code == 200
    other = APIClient()
    other.force_authenticate(UserFactory(target_language="fr"))
    theirs = _start(other)
    practice = ExamSession.objects.create(user=user, section="CE", cefr_level="A1")
    with mock.patch("apps.gamification.services.check_streak") as streak:
        _start(client)
    streak.assert_not_called()
    assert _session(old).completed_at is not None
    assert _session(theirs).completed_at is None
    practice.refresh_from_db()
    assert practice.completed_at is None


def test_pause_and_unpause_endpoints(client, exercises):
    body = _start(client)
    sid = body["session_id"]
    r = client.post(_url(sid, "pause"))
    assert r.status_code == 200
    assert r.json()["paused"] is True
    assert r.json()["paused_at"]
    refused = _answer(client, body)
    assert refused.status_code == 409
    assert refused.json()["code"] == "paused"
    assert not ExamResponse.objects.exists()
    r = client.post(_url(sid, "unpause"))
    assert r.status_code == 200
    assert r.json()["paused"] is False
    assert r.json()["pause_count"] == 1
    assert _answer(client, body).status_code == 200


def test_resume_body_while_paused(client, exercises):
    sid = _start(client)["session_id"]
    paused = client.post(_url(sid, "pause")).json()
    _shift(sid, timedelta(hours=1))
    body = client.get(_url(sid, "resume")).json()
    assert "completed" not in body
    assert body["paused"] is True
    assert body["remaining_seconds"] == paused["remaining_seconds"]


@pytest.mark.parametrize("action", ["pause", "unpause"])
def test_pause_other_users_session_404(client, exercises, action):
    sid = _start(client)["session_id"]
    other = APIClient()
    other.force_authenticate(UserFactory(target_language="fr"))
    assert other.post(_url(sid, action)).status_code == 404
    assert ExamSession.objects.get(pk=sid).paused_at is None


@pytest.mark.parametrize("action", ["pause", "unpause"])
def test_pause_practice_session_400(client, user, action):
    s = ExamSession.objects.create(user=user, section="CE", cefr_level="A1")
    r = client.post(_url(s.id, action))
    assert r.status_code == 400
    assert r.json()["code"] == "not_exam"


@pytest.mark.parametrize("action", ["pause", "unpause"])
def test_pause_completed_400(client, exercises, action):
    sid = _start(client)["session_id"]
    assert client.post(_url(sid, "complete")).status_code == 200
    r = client.post(_url(sid, action))
    assert r.status_code == 400
    assert r.json()["code"] == "completed"


def test_pause_after_the_deadline_409(client, exercises):
    sid = _start(client)["session_id"]
    _shift(sid, timedelta(hours=1))
    r = client.post(_url(sid, "pause"))
    assert r.status_code == 409
    assert r.json()["code"] == "deadline_passed"


def test_hub_offers_paused_and_untimed(client, exercises):
    paused = _start(client, "CE")
    client.post(_url(paused["session_id"], "pause"))
    _shift(paused["session_id"], timedelta(hours=1))
    untimed = _start(client, "CO", timed=False)

    sections = {s["code"]: s for s in client.get(HUB).json()["sections"]}
    ce = sections["CE"]["unfinished_exam"]
    assert ce["session_id"] == paused["session_id"]
    assert (ce["timed"], ce["paused"]) == (True, True)
    assert ce["remaining_seconds"] > 0
    assert ce["kind"] == "exam_short"
    assert ce["deadline_at"]
    co = sections["CO"]["unfinished_exam"]
    assert co["session_id"] == untimed["session_id"]
    assert (co["timed"], co["paused"]) == (False, False)
    assert co["remaining_seconds"] is None
    assert co["deadline_at"] is None


def test_hub_exam_mode_info(client):
    sections = {s["code"]: s for s in client.get(HUB).json()["sections"]}
    assert sections["CE"]["exam_mode"] == {"max_questions": 16, "seconds_per_question": 90}
    assert sections["CO"]["exam_mode"] == {"max_questions": 16, "seconds_per_question": 60}
    assert sections["EE"]["exam_mode"]["full_seconds"] == 3600
    assert "exam_mode" not in sections["EO"]


def _idle(user, days, **fields):
    return ExamSession.objects.create(
        user=user,
        section="CE",
        mode="mock",
        kind="exam_short",
        language="fr",
        last_activity_at=timezone.now() - timedelta(days=days),
        **fields,
    )


def test_cleanup_closes_inactive(user):
    now = timezone.now()
    old = _idle(user, 8, timed=False)
    recent = _idle(user, 6, timed=False)
    past = now - timedelta(hours=1)
    paused_recent = _idle(user, 0, deadline_at=past, paused_at=past - timedelta(minutes=5))
    paused_old = _idle(user, 8, deadline_at=past, paused_at=now - timedelta(days=8))
    with mock.patch("apps.gamification.services.check_streak") as streak:
        assert close_expired_exam_sessions() == 2
    streak.assert_not_called()
    for session in (old, recent, paused_recent, paused_old):
        session.refresh_from_db()
    assert old.completed_at is not None
    assert paused_old.completed_at is not None
    assert recent.completed_at is None
    assert paused_recent.completed_at is None


def test_cleanup_reports_idle_time_as_away(user):
    session = _idle(user, 8, timed=False)
    ExamSession.objects.filter(pk=session.pk).update(
        started_at=session.last_activity_at - timedelta(minutes=10)
    )
    assert close_expired_exam_sessions() == 1
    session.refresh_from_db()
    assert session.completed_at is not None
    # Ten minutes of work, then a week away: only the work is time used.
    assert 600 <= time_used_seconds(session) <= 601


def test_respond_sets_last_activity(client, exercises):
    body = _start(client)
    _shift(body["session_id"], timedelta(seconds=30))
    before = _session(body).last_activity_at
    assert _answer(client, body).status_code == 200
    assert _session(body).last_activity_at > before


def test_failed_co_start_keeps_the_unfinished_exam(client, exercises):
    old = _start(client, "CO")
    AudioClip.objects.all().delete()
    r = client.post(START, {"section": "CO", "kind": "exam_short"}, format="json")
    assert r.status_code == 409
    assert r.json()["code"] == "audio_not_ready"
    assert _session(old).completed_at is None


def test_start_with_nothing_to_draw_keeps_the_unfinished_exam(client, exercises):
    old = _start(client, "CE")
    ExamExercise.objects.filter(section="CE").update(is_active=False)
    r = client.post(START, {"section": "CE", "kind": "exam_short"}, format="json")
    assert r.status_code == 404
    assert _session(old).completed_at is None


def test_successful_co_start_closes_the_old_one(client, exercises):
    old = _start(client, "CO")
    _start(client, "CO")
    assert _session(old).completed_at is not None
