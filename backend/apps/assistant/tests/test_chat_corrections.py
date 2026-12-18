import json
import logging
from unittest.mock import MagicMock, patch

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.agents.models import Agent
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


def test_an_agent_run_conversation_is_never_checked(client_fr, capture, lucie):
    run = Conversation.objects.create(user=lucie, title="Run", context="agent:tuteur")
    res = client_fr.post(CHAT, {"message": TEXT, "conversation_id": run.pk}, format="json")
    assert res.data["corrections_pending"] is False


def test_a_short_message_is_not_checked(client_fr):
    res = client_fr.post(CHAT, {"message": "Merci !"}, format="json")
    assert res.data["corrections_pending"] is False


def test_roleplay_messages_are_checked(client_fr, capture):
    res = client_fr.post(CHAT, {"message": TEXT, "mode": "roleplay_market"}, format="json")
    assert res.data["corrections_pending"] is True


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
