"""An audio block keeps its language only when the speech endpoint accepts it (issue #202)."""

import pytest

from apps.assistant.blocks import _validate_audio


@pytest.mark.parametrize("lang", ["fr", "en"])
def test_a_supported_language_is_kept(lang):
    assert _validate_audio({"text": "Hello", "lang": lang})["lang"] == lang


@pytest.mark.parametrize("lang", [None, "", "en-US", "french", 3, ["fr"]])
def test_any_other_language_is_left_unset(lang):
    assert _validate_audio({"text": "Hello", "lang": lang}) == {"type": "audio", "text": "Hello"}


def test_a_missing_language_is_left_unset():
    assert _validate_audio({"text": "Hello"}) == {"type": "audio", "text": "Hello"}
