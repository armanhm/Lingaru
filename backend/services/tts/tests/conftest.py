import pytest
from django.core.cache import cache

from services.tts.service import GEMINI_COOLDOWN_KEY


@pytest.fixture(autouse=True)
def _no_gemini_cooldown():
    """The test cache lives for the whole run: no test inherits a cooldown."""
    cache.delete(GEMINI_COOLDOWN_KEY)
    yield
    cache.delete(GEMINI_COOLDOWN_KEY)
