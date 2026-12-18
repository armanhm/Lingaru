import json
import logging
import threading
from unittest.mock import MagicMock, patch

import pytest
from django.contrib.auth import get_user_model
from django.db import OperationalError
from rest_framework.test import APIClient

from apps.agents.models import Agent
from apps.assistant import tasks
from apps.assistant.models import Conversation, Message
from services.llm.base import LLMResponse

User = get_user_model()
CHAT = "/api/assistant/chat/"
CHAT_ROUTER = "apps.assistant.views.create_llm_router"
CHECK_ROUTER = "apps.core.practice.chat.create_llm_router"
TEXT = "Hier je suis allé au marché et je achète des pommes."
FIX_JSON = json.dumps(
    {
        "corrections": [
            {
                "original": "je achète",
                "corrected": "j'achète",
                "reason": "Devant une voyelle, je devient j'.",
                "point": None,
            }
        ]
    }
)


def _router(content=None, error=None):
    router = MagicMock()
    if error is not None:
        router.generate.side_effect = error
    else:
        router.generate.return_value = MagicMock(content=content)
    return router


@pytest.fixture
def lucie(db):
    return User.objects.create_user(
        username="lucie_test",
        email="lucie_test@example.com",
        password="pw12345!x",
        target_language="fr",
    )


@pytest.fixture
def client_fr(lucie):
    tutor = MagicMock()
    tutor.generate.return_value = LLMResponse(
        content="Super ! Et qu'est-ce que tu as acheté d'autre ?", provider="gemini", tokens_used=12
    )
    client = APIClient()
    client.force_authenticate(user=lucie)
    with patch(CHAT_ROUTER, return_value=tutor):
        yield client


@pytest.fixture
def other_client(db):
    other = User.objects.create_user(
        username="hugo_test",
        email="hugo_test@example.com",
        password="pw12345!x",
        target_language="fr",
    )
    client = APIClient()
    client.force_authenticate(user=other)
    return client


@pytest.fixture
def capture(django_capture_on_commit_callbacks):
    return django_capture_on_commit_callbacks


@pytest.fixture
def agent(db):
    return Agent.objects.create(slug="tuteur", name="Tuteur", system_prompt="Tu es un tuteur.")


@pytest.fixture
def checked_message(lucie):
    conversation = Conversation.objects.create(user=lucie, title="Au marché")
    return Message.objects.create(
        conversation=conversation,
        role="user",
        content=TEXT,
        correction_status="done",
        corrections=[
            {
                "id": "c1",
                "original": "je achète",
                "corrected": "j'achète",
                "reason": "Devant une voyelle, je devient j'.",
                "point": None,
            }
        ],
    )


def test_a_typed_message_is_checked_and_its_corrections_stored(client_fr, capture):
    with patch(CHECK_ROUTER, return_value=_router(FIX_JSON)), capture(execute=True):
        res = client_fr.post(CHAT, {"message": TEXT, "mode": "conversation"}, format="json")
    assert res.data["corrections_pending"] is True
    msg = Message.objects.get(pk=res.data["user_message_id"])
    assert msg.role == "user" and msg.correction_status == "done"
    assert [c["original"] for c in msg.corrections] == ["je achète"]
    assert len(msg.corrections[0]["id"]) == 8


@pytest.mark.parametrize(
    "extra",
    [
        {"mode": "grammar_correction"},
        {"mode": "conversation", "agent_slug": "tuteur"},
        {"mode": "conversation", "check_mistakes": False},
    ],
)
def test_these_turns_are_never_checked(client_fr, capture, extra, agent):
    with capture(execute=True):
        res = client_fr.post(CHAT, {"message": TEXT, **extra}, format="json")
    assert res.data["corrections_pending"] is False
    assert Message.objects.get(pk=res.data["user_message_id"]).correction_status == ""


def test_an_agent_run_conversation_is_never_checked(client_fr, lucie):
    run = Conversation.objects.create(user=lucie, title="Run", context="agent:tuteur")
    res = client_fr.post(CHAT, {"message": TEXT, "conversation_id": run.pk}, format="json")
    assert res.data["corrections_pending"] is False


def test_a_short_message_is_not_checked(client_fr):
    res = client_fr.post(CHAT, {"message": "Merci !"}, format="json")
    assert res.data["corrections_pending"] is False


def test_roleplay_messages_are_checked(client_fr, capture):
    with capture(execute=True):
        res = client_fr.post(CHAT, {"message": TEXT, "mode": "roleplay_market"}, format="json")
    assert res.data["corrections_pending"] is True
    assert Message.objects.get(pk=res.data["user_message_id"]).correction_status == "done"


def test_the_page_reads_its_message_corrections(client_fr, checked_message):
    res = client_fr.get(f"/api/assistant/messages/{checked_message.pk}/corrections/")
    assert res.data["status"] == "done"
    assert set(res.data["corrections"][0]) == {"id", "original", "corrected", "reason"}


def test_corrections_of_another_learner_are_404(other_client, checked_message):
    res = other_client.get(f"/api/assistant/messages/{checked_message.pk}/corrections/")
    assert res.status_code == 404


def test_corrections_of_a_tutor_reply_are_404(client_fr, checked_message):
    reply = Message.objects.create(
        conversation=checked_message.conversation, role="assistant", content="Très bien !"
    )
    assert client_fr.get(f"/api/assistant/messages/{reply.pk}/corrections/").status_code == 404


def test_a_failed_check_ends_failed_after_its_retries(client_fr, capture):
    router = _router(error=RuntimeError("down"))
    with patch(CHECK_ROUTER, return_value=router), capture(execute=True):
        res = client_fr.post(CHAT, {"message": TEXT}, format="json")
    assert Message.objects.get(pk=res.data["user_message_id"]).correction_status == "failed"
    assert router.generate.call_count == 3  # the first try and its two retries
    assert res.status_code == 200  # the tutor's reply is not affected


def test_no_chat_text_in_logs(client_fr, capture, caplog):
    error = RuntimeError(f"provider echoed: {TEXT}")
    with (
        caplog.at_level(logging.DEBUG),
        patch(CHECK_ROUTER, return_value=_router(error=error)),
        capture(execute=True),
    ):
        client_fr.post(CHAT, {"message": TEXT}, format="json")
    assert caplog.records
    assert "je achète" not in caplog.text


def test_conversation_detail_carries_corrections(client_fr, checked_message):
    res = client_fr.get(f"/api/assistant/conversations/{checked_message.conversation_id}/")
    mine = next(m for m in res.data["messages"] if m["id"] == checked_message.pk)
    assert mine["correction_status"] == "done" and mine["corrections"][0]["corrected"] == "j'achète"


# The check in a thread of its own (local development, where Celery runs eagerly)


@pytest.fixture
def check_threads(settings):
    """Turns the thread path on and keeps each check thread, so a test can join it."""
    settings.ASSISTANT_CHECK_IN_THREAD = True
    started = []
    start = tasks.start_check_thread

    def record(message_id):
        thread = start(message_id)
        started.append(thread)
        return thread

    with patch("apps.assistant.tasks.start_check_thread", side_effect=record):
        yield started


def _join(threads):
    for thread in threads:
        thread.join(timeout=10)
        assert not thread.is_alive()


@pytest.mark.django_db(transaction=True)
def test_in_a_thread_the_check_is_stored(client_fr, check_threads):
    with patch(CHECK_ROUTER, return_value=_router(FIX_JSON)):
        res = client_fr.post(CHAT, {"message": TEXT}, format="json")
        _join(check_threads)
    assert len(check_threads) == 1
    msg = Message.objects.get(pk=res.data["user_message_id"])
    assert msg.correction_status == "done"
    assert [c["corrected"] for c in msg.corrections] == ["j'achète"]


@pytest.mark.django_db(transaction=True)
def test_in_a_thread_the_tutor_answers_before_the_check(client_fr, check_threads):
    calls = MagicMock()
    calls.tutor.return_value = LLMResponse(content="Super !", provider="gemini", tokens_used=3)
    calls.check.return_value = MagicMock(content=FIX_JSON)
    tutor, check = MagicMock(generate=calls.tutor), MagicMock(generate=calls.check)
    tutor_asked = threading.Event()
    calls.tutor.side_effect = lambda *a, **k: (tutor_asked.set(), calls.tutor.return_value)[1]

    def check_router(*args, **kwargs):
        # Inline, this waits out its timeout and the check is then asked first.
        tutor_asked.wait(timeout=3)
        return check

    with patch(CHAT_ROUTER, return_value=tutor), patch(CHECK_ROUTER, side_effect=check_router):
        res = client_fr.post(CHAT, {"message": TEXT}, format="json")
        _join(check_threads)
    assert [name for name, _, _ in calls.mock_calls] == ["tutor", "check"]
    assert Message.objects.get(pk=res.data["user_message_id"]).correction_status == "done"


@pytest.mark.django_db(transaction=True)
def test_a_store_that_meets_a_locked_database_tries_once_more(client_fr, check_threads):
    store = tasks._store
    seen = []

    def locked_once(message_id, marks):
        seen.append(message_id)
        if len(seen) == 1:
            raise OperationalError("database is locked")
        return store(message_id, marks)

    with (
        patch(CHECK_ROUTER, return_value=_router(FIX_JSON)) as factory,
        patch("apps.assistant.tasks._store", side_effect=locked_once),
        patch("apps.assistant.tasks.time.sleep") as sleep,
    ):
        res = client_fr.post(CHAT, {"message": TEXT}, format="json")
        _join(check_threads)
    assert len(seen) == 2
    sleep.assert_called_once_with(tasks.LOCKED_WAIT)
    assert factory.return_value.generate.call_count == 1  # no second AI call for the lock
    assert Message.objects.get(pk=res.data["user_message_id"]).correction_status == "done"
