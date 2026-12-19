import json
from unittest.mock import MagicMock, patch

import pytest


@pytest.fixture(autouse=True)
def offline_chat_check():
    """Every chat check in these tests gets a fake marker reply: no AI call, ever. A test that
    needs another reply patches the router again inside the test."""
    router = MagicMock()
    router.generate.return_value = MagicMock(content=json.dumps({"corrections": []}))
    with patch("apps.core.practice.chat.create_llm_router", return_value=router):
        yield router
