import json
from datetime import date, timedelta
from unittest.mock import MagicMock, patch

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.models import DailySession, MapPoint, PracticeAnswer
from apps.core.practice.answers import queue_key, requeue_stale, retry_pending_for
from apps.core.sessions.builder import session_date
from apps.core.tasks import build_due_sessions

User = get_user_model()
URL = "/api/core/today/practice/"
ROUTER = "apps.core.practice.marking.create_llm_router"
QUEUE = "apps.core.practice.tasks.mark_practice_answer.delay"
TEXT = "Il faut que les gens prennent le bus, car les voitures polluent la ville."


def _user(name, **kw):
    kw.setdefault("target_language", "fr")
    return User.objects.create_user(
        username=name, email=f"{name}@example.com", password="pw12345!x", **kw
    )


def _client(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _item(kind):
    return {
        "id": "w1" if kind == "write" else "s1",
        "kind": kind,
        "prompt": "Faut-il interdire les voitures ?",
        "skill": "writing" if kind == "write" else "speaking",
        "points": ["grammar:subj"],
        "level": "B1",
    }


@pytest.fixture(autouse=True)
def _clean_cache():
    # The queue keys live in the cache, and answer ids repeat between tests.
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def user(db):
    return _user("marie_test")


@pytest.fixture
def point(db):
    return MapPoint.objects.create(
        kind="grammar", key="grammar:subj", label_fr="le subjonctif", cefr_level="B1"
    )


@pytest.fixture
def session(user, point):
    return DailySession.objects.create(
        user=user,
        date=session_date(user),
        status="full",
        items=[],
        practice=[_item("write"), _item("speak")],
    )


def _mark_reply():
    return json.dumps(
        {
            "score": 14,
            "level": "B1",
            "corrections": [
                {
                    "original": "que il",
                    "corrected": "qu'il",
                    "reason": "Elision.",
                    "point": "grammar:subj",
                }
            ],
            "target_used": True,
        }
    )


def _router():
    router = MagicMock()
    router.generate.return_value = MagicMock(content=_mark_reply())
    return router


def _post(client, session, item_id="w1", **body):
    return client.post(URL, {"session_id": session.id, "item_id": item_id, **body}, format="json")


def _pending(session, item_id="w1", age=timedelta(minutes=3), tries=0):
    kind = "write" if item_id == "w1" else "speak"
    answer = PracticeAnswer.objects.create(
        user=session.user,
        session=session,
        item_id=item_id,
        kind=kind,
        given=TEXT,
        tries=tries,
    )
    PracticeAnswer.objects.filter(pk=answer.pk).update(created_at=timezone.now() - age)
    return answer


def test_send_text_marks(session, django_capture_on_commit_callbacks):
    with (
        patch(ROUTER, return_value=_router()),
        django_capture_on_commit_callbacks(execute=True),
    ):
        response = _post(_client(session.user), session, text=TEXT)
    assert response.status_code == 200
    # The POST answers before marking; the poll shows the mark.
    answer = PracticeAnswer.objects.get()
    assert answer.status == "marked"
    poll = _client(session.user).get(f"{URL}{answer.id}/")
    assert poll.status_code == 200
    body = poll.data
    assert body["id"] == "w1"
    assert body["answer"]["status"] == "marked"
    assert body["answer"]["given"] == TEXT
    mark = body["answer"]["mark"]
    assert mark["score"] == 14
    assert mark["target_used"] is True
    assert mark["corrections"][0]["point"] == "grammar:subj"
    assert mark["corrections"][0]["label_fr"] == "le subjonctif"
    assert body["target"] == {"key": "grammar:subj", "label_fr": "le subjonctif"}


def test_send_twice_one_row(session):
    client = _client(session.user)
    with patch(QUEUE) as delay:
        first = _post(client, session, text=TEXT)
        second = _post(client, session, text="Un autre texte tout à fait différent ici.")
    assert first.status_code == 200
    assert second.status_code == 200
    assert PracticeAnswer.objects.count() == 1
    assert second.data["answer"]["given"] == TEXT
    assert second.data["answer"]["id"] == first.data["answer"]["id"]


def test_skip(session):
    with patch(QUEUE) as delay:
        response = _post(_client(session.user), session, item_id="s1", skip=True)
    assert response.status_code == 200
    assert response.data["answer"]["status"] == "skipped"
    assert response.data["answer"]["mark"] is None
    assert PracticeAnswer.objects.get().status == "skipped"
    delay.assert_not_called()


@pytest.mark.parametrize(
    "item_id,text,code",
    [
        ("w1", "x" * 19, 400),
        ("w1", "  " + "x" * 19 + "  ", 400),
        ("w1", "x" * 1201, 400),
        ("w1", "x" * 20, 200),
        ("w1", "x" * 1200, 200),
        ("s1", "", 400),
        ("s1", "   ", 400),
        ("s1", "x", 200),
        ("s1", "x" * 1201, 400),
    ],
)
def test_text_length_rules(session, item_id, text, code):
    with patch(QUEUE):
        response = _post(_client(session.user), session, item_id=item_id, text=text)
    assert response.status_code == code


def test_bad_bodies(session):
    client = _client(session.user)
    assert client.post(URL, {"item_id": "w1", "text": TEXT}, format="json").status_code == 400
    assert (
        client.post(URL, {"session_id": session.id, "text": TEXT}, format="json").status_code == 400
    )
    assert _post(client, session).status_code == 400
    assert _post(client, session, text=123).status_code == 400


def test_unknown_item_and_session_404(session):
    client = _client(session.user)
    assert _post(client, session, item_id="w9", text=TEXT).status_code == 404
    gone = client.post(URL, {"session_id": 10**12, "item_id": "w1", "text": TEXT}, format="json")
    assert gone.status_code == 404


def test_other_users_session_404(session):
    other = _user("luc_test")
    assert _post(_client(other), session, text=TEXT).status_code == 404
    assert PracticeAnswer.objects.count() == 0


def test_english_learner_404(db):
    en = _user("anna_test", target_language="en")
    session = DailySession.objects.create(
        user=en, date=session_date(en), status="full", practice=[_item("write")]
    )
    assert _post(_client(en), session, text=TEXT).status_code == 404


def test_poll_english_learner_404(session):
    answer = _pending(session)
    session.user.target_language = "en"
    session.user.save(update_fields=["target_language"])
    assert _client(session.user).get(f"{URL}{answer.id}/").status_code == 404


def test_poll_own_only(session):
    answer = _pending(session)
    other = _user("luc_test")
    assert _client(other).get(f"{URL}{answer.id}/").status_code == 404
    assert _client(session.user).get(f"{URL}{answer.id}/").status_code == 200


def test_open_requeues_stale(session):
    old = _pending(session, "w1", age=timedelta(minutes=3))
    _pending(session, "s1", age=timedelta(minutes=1))
    with patch(QUEUE) as delay, patch("django.db.transaction.on_commit", side_effect=lambda f: f()):
        response = _client(session.user).get("/api/core/today/?open=1")
    assert response.status_code == 200
    delay.assert_called_once_with(old.id)


def test_requeue_stale_bounds_tries(session):
    _pending(session, "w1", tries=8)
    with patch(QUEUE) as delay, patch("django.db.transaction.on_commit", side_effect=lambda f: f()):
        assert requeue_stale(session) == 0
    delay.assert_not_called()


def test_nightly_retry_last_7_days(user, point):
    old = DailySession.objects.create(
        user=user, date=session_date(user) - timedelta(days=8), practice=[_item("write")]
    )
    recent = DailySession.objects.create(
        user=user, date=session_date(user) - timedelta(days=3), practice=[_item("write")]
    )
    stale = _pending(old, "w1", age=timedelta(days=8))
    fresh = _pending(recent, "w1", age=timedelta(days=3))
    with patch(QUEUE) as delay, patch("django.db.transaction.on_commit", side_effect=lambda f: f()):
        assert retry_pending_for(user) == 1
    delay.assert_called_once_with(fresh.id)
    assert stale.id != fresh.id


def test_build_due_sessions_calls_retry(user):
    with (
        patch("apps.core.tasks.retry_pending_for") as retry,
        patch("apps.core.tasks.build_session"),
        patch("apps.core.tasks.is_active", return_value=True),
        patch("apps.core.tasks.session_date", return_value=date(2030, 1, 2)),
        patch("apps.core.tasks.local_now") as now,
    ):
        now.return_value.hour = 3
        build_due_sessions()
    assert [c.args[0] for c in retry.call_args_list].count(user) == 1


def test_today_payload_has_practice(session):
    answer = _pending(session, "w1")
    response = _client(session.user).get("/api/core/today/")
    assert response.status_code == 200
    practice = response.data["practice"]
    assert [p["id"] for p in practice] == ["w1", "s1"]
    assert practice[0]["answer"]["id"] == answer.id
    assert practice[0]["answer"]["status"] == "pending"
    assert practice[1]["answer"] is None
    target = {"key": "grammar:subj", "label_fr": "le subjonctif"}
    assert [p["target"] for p in practice] == [target, target]


def test_transcribe_throttled(user):
    cache.clear()
    client = _client(user)
    stt = MagicMock()
    stt.return_value.transcribe.return_value = MagicMock(transcription="bonjour")
    with patch("apps.media.views.GroqWhisperProvider", stt):
        for _ in range(60):
            audio = SimpleUploadedFile("r.webm", b"data", content_type="audio/webm")
            ok = client.post("/api/media/transcribe/", {"audio": audio}, format="multipart")
            assert ok.status_code == 200
        audio = SimpleUploadedFile("r.webm", b"data", content_type="audio/webm")
        blocked = client.post("/api/media/transcribe/", {"audio": audio}, format="multipart")
    assert blocked.status_code == 429
    cache.clear()


def test_send_holds_the_queue_key(session):
    with patch(QUEUE) as delay, patch("django.db.transaction.on_commit", side_effect=lambda f: f()):
        response = _post(_client(session.user), session, text=TEXT)
        answer = PracticeAnswer.objects.get()
        PracticeAnswer.objects.filter(pk=answer.pk).update(
            created_at=timezone.now() - timedelta(minutes=3)
        )
        assert response.status_code == 200
        assert requeue_stale(session) == 0
    delay.assert_called_once_with(answer.id)
    assert cache.get(queue_key(answer.id)) == 1


def test_requeue_stale_skips_a_held_answer(session):
    held = _pending(session, "w1")
    free = _pending(session, "s1")
    cache.add(queue_key(held.id), 1, 180)
    with patch(QUEUE) as delay, patch("django.db.transaction.on_commit", side_effect=lambda f: f()):
        assert requeue_stale(session) == 1
        # A second open within the hold stacks no second chain.
        assert requeue_stale(session) == 0
    delay.assert_called_once_with(free.id)


def test_nightly_retry_ignores_the_tries_cap(user, point):
    recent = DailySession.objects.create(
        user=user, date=session_date(user) - timedelta(days=2), practice=[_item("write")]
    )
    tired = _pending(recent, "w1", age=timedelta(days=2), tries=8)
    with patch(QUEUE) as delay, patch("django.db.transaction.on_commit", side_effect=lambda f: f()):
        assert requeue_stale(recent) == 0  # Today stops at 8 tries
        assert retry_pending_for(user) == 1
    delay.assert_called_once_with(tired.id)


def test_nightly_retry_skips_a_held_answer(user, point):
    recent = DailySession.objects.create(
        user=user, date=session_date(user) - timedelta(days=1), practice=[_item("write")]
    )
    answer = _pending(recent, "w1", age=timedelta(days=1))
    cache.add(queue_key(answer.id), 1, 180)
    with patch(QUEUE) as delay, patch("django.db.transaction.on_commit", side_effect=lambda f: f()):
        assert retry_pending_for(user) == 0
    delay.assert_not_called()


def test_nightly_retry_failure_is_not_a_build_failure(user):
    learners = User.objects.filter(target_language="fr", is_active=True).count()
    assert learners >= 1
    with (
        patch("apps.core.tasks.retry_pending_for", side_effect=RuntimeError("queue down")) as retry,
        patch("apps.core.tasks.build_session"),
        patch("apps.core.tasks.is_active", return_value=True),
        patch("apps.core.tasks.session_date", return_value=date(2030, 1, 2)),
        patch("apps.core.tasks.local_now") as now,
    ):
        now.return_value.hour = 3
        result = build_due_sessions()
    assert result == {"built": learners, "failed": 0}
    assert user in [c.args[0] for c in retry.call_args_list]


CACHE_ADD = "apps.core.practice.answers.cache.add"


def test_send_survives_a_cache_outage(session, caplog):
    with (
        patch(CACHE_ADD, side_effect=ConnectionError("cache down")),
        patch(QUEUE) as delay,
        patch("django.db.transaction.on_commit", side_effect=lambda f: f()),
    ):
        response = _post(_client(session.user), session, text=TEXT)
    assert response.status_code == 200
    answer = PracticeAnswer.objects.get()
    assert response.data["answer"]["id"] == answer.id
    assert response.data["answer"]["status"] == "pending"
    delay.assert_called_once_with(answer.id)
    assert "prennent le bus" not in caplog.text


def test_today_open_survives_a_cache_outage(session):
    old = _pending(session, "w1", age=timedelta(minutes=3))
    with (
        patch(CACHE_ADD, side_effect=ConnectionError("cache down")),
        patch(QUEUE) as delay,
        patch("django.db.transaction.on_commit", side_effect=lambda f: f()),
    ):
        response = _client(session.user).get("/api/core/today/?open=1")
    assert response.status_code == 200
    delay.assert_called_once_with(old.id)
