"""The extractor reads its reply with services.llm.json_reply (#86)."""

from unittest import mock

import pytest

from apps.memory.models import MemoryExtractionLog
from services.llm.base import LLMResponse
from services.memory.extractor import maybe_extract_note


def _extract(user, reply):
    router = mock.Mock()
    router.generate.return_value = LLMResponse(content=reply, provider="groq", tokens_used=1)
    with mock.patch("services.memory.extractor.create_llm_router", return_value=router) as factory:
        note = maybe_extract_note(user=user, user_message="remember this", assistant_response="ok")
    return note, router, factory


@pytest.mark.django_db
@pytest.mark.parametrize("reply", ['```json\n[{"a": 1}, {"b": 2}]\n```', '["x"]', "42"])
def test_a_reply_that_is_not_an_object_returns_none_and_logs(user, reply):
    # A fenced list used to escape as AttributeError: the extractor never raises.
    note, _, _ = _extract(user, reply)
    assert note is None
    assert MemoryExtractionLog.objects.get(user=user).extracted is False


@pytest.mark.django_db
def test_asks_for_json_and_reads_prose_around_the_object(user):
    reply = 'Sure: {"remember": true, "content": "Likes jazz", "category": "preference"}'
    note, router, factory = _extract(user, reply)
    assert note is not None and note.content == "Likes jazz"
    assert router.generate.call_args.kwargs["json"] is True
    assert factory.call_args.kwargs["check"]("[1]") is False


@pytest.mark.django_db
@pytest.mark.parametrize("content", ["42", "[1]", '{"a": 1}', "true"])
def test_a_content_that_is_not_text_saves_nothing(user, content):
    note, _, _ = _extract(user, '{"remember": true, "content": ' + content + "}")
    assert note is None
    assert MemoryExtractionLog.objects.get(user=user).extracted is False
