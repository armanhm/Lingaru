"""Every mode and scene the chat page offers is one the server takes and has a prompt for."""

from unittest.mock import MagicMock, patch

import pytest

from services.llm.base import LLMResponse
from services.llm.prompts import SYSTEM_PROMPTS

from .page_lists import page_modes

OFFERED = [(language, mode) for language in ("fr", "en") for mode in page_modes(language)]


def test_the_page_offers_scenes_in_both_languages():
    for language in ("fr", "en"):
        modes = page_modes(language)
        assert "conversation" in modes
        assert sum(mode.startswith("roleplay_") for mode in modes) >= 5


@pytest.mark.django_db
@pytest.mark.parametrize(("language", "mode"), OFFERED)
def test_a_message_is_answered_with_the_modes_own_prompt(api_client, user, language, mode):
    user.target_language = language
    user.save(update_fields=["target_language"])
    api_client.force_authenticate(user=user)
    router = MagicMock()
    router.generate.return_value = LLMResponse(content="Ok.", provider="gemini", tokens_used=5)
    with (
        patch("apps.assistant.engine.create_llm_router", return_value=router),
        patch("apps.assistant.engine.retrieve_context_for_query", return_value=None),
    ):
        res = api_client.post(
            "/api/assistant/chat/", {"message": "Hello", "mode": mode}, format="json"
        )
    assert res.status_code == 200, res.data
    prompts = SYSTEM_PROMPTS[language]
    assert prompts[mode] in router.generate.call_args.kwargs["system_prompt"]
    # Its own: an unknown mode falls back to the conversation's.
    assert list(prompts.values()).count(prompts[mode]) == 1
