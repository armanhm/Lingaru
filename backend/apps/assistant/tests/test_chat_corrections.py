import json
import logging
import threading
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from django.contrib.auth import get_user_model
from django.db import OperationalError
from rest_framework.test import APIClient

from apps.agents.models import Agent
from apps.assistant import tasks
from apps.assistant.models import Conversation, Message
from apps.core.models import Attempt, MapPoint
from apps.progress.models import MistakeEntry
from services.llm.base import LLMResponse

User = get_user_model()
CHAT = "/api/assistant/chat/"
CHAT_ROUTER = "apps.assistant.engine.create_llm_router"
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
    """Turns the thread path on. The check thread a request asks for starts only once the
    response is back (run()), so it never races the request's own writes on the in-memory test
    database; run() joins it."""
    settings.ASSISTANT_CHECK_IN_THREAD = True
    asked = []
    start = tasks.start_check_thread

    def run():
        threads = [start(message_id) for message_id in asked]
        for thread in threads:
            thread.join(timeout=10)
            assert not thread.is_alive()
        return threads

    with patch("apps.assistant.tasks.start_check_thread", side_effect=asked.append):
        yield SimpleNamespace(asked=asked, run=run)


@pytest.mark.django_db(transaction=True)
def test_in_a_thread_the_check_is_stored(client_fr, check_threads):
    with patch(CHECK_ROUTER, return_value=_router(FIX_JSON)):
        res = client_fr.post(CHAT, {"message": TEXT}, format="json")
        msg = Message.objects.get(pk=res.data["user_message_id"])
        assert check_threads.asked == [msg.pk]
        assert msg.correction_status == "pending"  # the request did not check it inline
        check_threads.run()
    msg.refresh_from_db()
    assert msg.correction_status == "done"
    assert [c["corrected"] for c in msg.corrections] == ["j'achète"]


@pytest.mark.django_db(transaction=True)
def test_in_a_thread_the_tutor_answers_before_the_check(client_fr, check_threads):
    calls = MagicMock()
    calls.tutor.return_value = LLMResponse(content="Super !", provider="gemini", tokens_used=3)
    calls.check.return_value = MagicMock(content=FIX_JSON)
    tutor, check = MagicMock(generate=calls.tutor), MagicMock(generate=calls.check)
    with patch(CHAT_ROUTER, return_value=tutor), patch(CHECK_ROUTER, return_value=check):
        res = client_fr.post(CHAT, {"message": TEXT}, format="json")
        check_threads.run()
    # Run inline by the request, the check would be asked first.
    assert [name for name, _, _ in calls.mock_calls] == ["tutor", "check"]
    assert Message.objects.get(pk=res.data["user_message_id"]).correction_status == "done"


def test_start_check_thread_does_not_wait_for_the_check():
    release = threading.Event()
    with patch("apps.assistant.tasks._check_now", side_effect=lambda _id: release.wait(5)) as run:
        thread = tasks.start_check_thread(7)
        assert thread.daemon and thread.is_alive()  # returned while the check still runs
        release.set()
        thread.join(timeout=5)
    assert not thread.is_alive()
    run.assert_called_once_with(7)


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
        check_threads.run()
    assert len(seen) == 2
    sleep.assert_called_once_with(tasks.LOCKED_WAIT)
    assert factory.return_value.generate.call_count == 1  # no second AI call for the lock
    assert Message.objects.get(pk=res.data["user_message_id"]).correction_status == "done"


def test_a_first_read_that_meets_a_locked_table_is_tried_again(pending_message):
    load = tasks._load
    seen = []

    def locked_twice(message_id):
        seen.append(message_id)
        if len(seen) < 3:
            raise OperationalError("database table is locked: assistant_messages")
        return load(message_id)

    with (
        patch(CHECK_ROUTER, return_value=_router(FIX_JSON)),
        patch("apps.assistant.tasks._load", side_effect=locked_twice),
        patch("apps.assistant.tasks.time.sleep") as sleep,
    ):
        tasks.check_chat_message.apply(args=[pending_message.pk])
    assert len(seen) == 3 == tasks.LOCKED_TRIES
    assert sleep.call_count == 2
    pending_message.refresh_from_db()
    assert pending_message.correction_status == "done"


def test_a_first_read_that_stays_locked_ends_failed_after_its_retries(pending_message, caplog):
    locked = OperationalError(f"database table is locked: {TEXT}")
    with (
        caplog.at_level(logging.DEBUG),
        patch(CHECK_ROUTER) as factory,
        patch("apps.assistant.tasks._load", side_effect=locked) as load,
        patch("apps.assistant.tasks.time.sleep"),
    ):
        result = tasks.check_chat_message.apply(args=[pending_message.pk])
    # Each run tries the read LOCKED_TRIES times; the first run and its two retries.
    assert load.call_count == tasks.LOCKED_TRIES * 3
    assert result.get() == {"status": "failed"}
    factory.assert_not_called()
    pending_message.refresh_from_db()
    assert pending_message.correction_status == "failed"  # never pending forever
    assert caplog.records
    assert "je achète" not in caplog.text


def test_a_first_read_with_another_error_is_raised(pending_message):
    with (
        patch(
            "apps.assistant.tasks._load", side_effect=OperationalError("no such table: elsewhere")
        ) as load,
        patch("apps.assistant.tasks.time.sleep"),
        pytest.raises(OperationalError),
    ):
        tasks.check_chat_message.apply(args=[pending_message.pk])
    assert load.call_count == 1


# Recording corrections into practice, and "Not a mistake"

ACCORD_TEXT = "Elle habite dans une beau maison près de la gare."
ACCORD_JSON = json.dumps(
    {
        "corrections": [
            {
                "original": "une beau maison",
                "corrected": "une belle maison",
                "reason": "Maison est féminin : belle.",
                "point": "grammar:accord",
            }
        ]
    }
)


@pytest.fixture
def accord(db):
    # A1, the lowest level: allowed_points offers the marker only points at or below the
    # learner's level (Lucie's is B1, one below her default B2 target), so an A1 point is
    # offered whatever her level, and the correction is recorded on it.
    return MapPoint.objects.create(
        kind="grammar", key="grammar:accord", label_fr="l'accord de l'adjectif", cefr_level="A1"
    )


@pytest.fixture
def checked_with_point(client_fr, capture, accord):
    """A post checked with one correction on grammar:accord: its attempt and journal entry are
    stored."""
    with patch(CHECK_ROUTER, return_value=_router(ACCORD_JSON)), capture(execute=True):
        res = client_fr.post(CHAT, {"message": ACCORD_TEXT}, format="json")
    return Message.objects.get(pk=res.data["user_message_id"])


@pytest.fixture
def pending_message(lucie):
    conversation = Conversation.objects.create(user=lucie, title="En attente")
    return Message.objects.create(
        conversation=conversation, role="user", content=TEXT, correction_status="pending"
    )


def _dismiss(client, message, cid):
    return client.delete(f"/api/assistant/messages/{message.pk}/corrections/{cid}/")


def test_the_task_records_each_correction(client_fr, capture, accord):
    with patch(CHECK_ROUTER, return_value=_router(ACCORD_JSON)), capture(execute=True):
        res = client_fr.post(CHAT, {"message": ACCORD_TEXT}, format="json")
    msg = Message.objects.get(pk=res.data["user_message_id"])
    assert msg.correction_status == "done"
    entry = MistakeEntry.objects.get()
    assert (entry.user_answer, entry.correct_answer) == ("une beau maison", "une belle maison")
    attempt = Attempt.objects.get(source="core_chat")
    assert attempt.source_ref == f"chat:{msg.pk}:{msg.corrections[0]['id']}"
    assert list(attempt.points.all()) == [accord]
    assert msg.corrections[0]["mistake_id"] == entry.pk
    public = client_fr.get(f"/api/assistant/messages/{msg.pk}/corrections/").data["corrections"]
    assert "mistake_id" not in public[0] and "point" not in public[0]


def test_second_run_records_nothing_more(checked_message):
    checked_message.correction_status = "pending"
    checked_message.save()  # a redelivery
    before = MistakeEntry.objects.count()
    tasks.check_chat_message.delay(checked_message.pk)
    assert MistakeEntry.objects.count() == before
    checked_message.refresh_from_db()
    assert checked_message.correction_status == "done"
    assert [c["id"] for c in checked_message.corrections] == ["c1"]


def test_a_redelivery_after_recording_records_nothing_more(checked_with_point):
    with patch(CHECK_ROUTER, return_value=_router(ACCORD_JSON)) as factory:
        tasks.check_chat_message.delay(checked_with_point.pk)
    assert factory.call_count == 0  # "done" rows are left alone
    assert MistakeEntry.objects.count() == 1
    assert Attempt.objects.filter(source="core_chat").count() == 1


def test_not_a_mistake_removes_the_correction_and_its_effect(client_fr, checked_with_point):
    cid = checked_with_point.corrections[0]["id"]
    res = _dismiss(client_fr, checked_with_point, cid)
    assert res.status_code == 200 and res.data["corrections"] == []
    checked_with_point.refresh_from_db()
    assert checked_with_point.corrections == []
    assert not Attempt.objects.filter(source="core_chat").exists()
    assert not MistakeEntry.objects.exists()


def test_not_a_mistake_keeps_the_other_corrections(client_fr, checked_message):
    checked_message.corrections = [
        *checked_message.corrections,
        {"id": "c2", "original": "allé", "corrected": "allée", "reason": "Elle.", "point": None},
    ]
    checked_message.save()
    res = _dismiss(client_fr, checked_message, "c1")
    assert res.status_code == 200
    assert [c["id"] for c in res.data["corrections"]] == ["c2"]
    assert set(res.data["corrections"][0]) == {"id", "original", "corrected", "reason"}


def test_dismiss_twice_is_404_the_second_time(client_fr, checked_with_point):
    cid = checked_with_point.corrections[0]["id"]
    assert _dismiss(client_fr, checked_with_point, cid).status_code == 200
    assert _dismiss(client_fr, checked_with_point, cid).status_code == 404


def test_dismiss_an_unknown_correction_is_404(client_fr, checked_with_point):
    assert _dismiss(client_fr, checked_with_point, "nope").status_code == 404
    assert MistakeEntry.objects.count() == 1
    assert Attempt.objects.filter(source="core_chat").count() == 1


def test_dismiss_on_a_pending_message_is_404(client_fr, pending_message):
    assert _dismiss(client_fr, pending_message, "c1").status_code == 404


def test_dismiss_on_another_learners_message_is_404(other_client, checked_with_point):
    cid = checked_with_point.corrections[0]["id"]
    assert _dismiss(other_client, checked_with_point, cid).status_code == 404
    assert Attempt.objects.filter(source="core_chat").count() == 1
    assert MistakeEntry.objects.count() == 1
    checked_with_point.refresh_from_db()
    assert [c["id"] for c in checked_with_point.corrections] == [cid]


# The setting "Correct my messages in chat"


def test_the_setting_is_on_by_default_and_patchable(client_fr, lucie):
    assert client_fr.get("/api/users/me/").data["correct_chat_messages"] is True
    client_fr.patch("/api/users/me/", {"correct_chat_messages": False}, format="json")
    lucie.refresh_from_db()
    assert lucie.correct_chat_messages is False


def test_with_the_setting_off_nothing_is_checked(client_fr, lucie):
    lucie.correct_chat_messages = False
    lucie.save()
    res = client_fr.post(CHAT, {"message": TEXT}, format="json")
    assert res.data["corrections_pending"] is False


def test_task_stores_nothing_when_the_setting_went_off(pending_message, lucie):
    lucie.correct_chat_messages = False
    lucie.save()
    with patch(CHECK_ROUTER) as factory:
        tasks.check_chat_message.delay(pending_message.pk)
    factory.assert_not_called()
    pending_message.refresh_from_db()
    assert pending_message.correction_status == "" and pending_message.corrections == []
