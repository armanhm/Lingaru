"""Tests for video lesson task helpers."""

from unittest.mock import MagicMock, patch

import pytest

from apps.content.tasks import _extract_youtube_id


class TestExtractYoutubeId:
    def test_standard_watch_url(self):
        assert _extract_youtube_id("https://www.youtube.com/watch?v=dQw4w9WgXcQ") == "dQw4w9WgXcQ"

    def test_short_url(self):
        assert _extract_youtube_id("https://youtu.be/dQw4w9WgXcQ") == "dQw4w9WgXcQ"

    def test_embed_url(self):
        assert _extract_youtube_id("https://www.youtube.com/embed/dQw4w9WgXcQ") == "dQw4w9WgXcQ"

    def test_shorts_url(self):
        assert _extract_youtube_id("https://www.youtube.com/shorts/dQw4w9WgXcQ") == "dQw4w9WgXcQ"

    def test_url_with_extra_params(self):
        assert (
            _extract_youtube_id("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s")
            == "dQw4w9WgXcQ"
        )

    def test_invalid_url_returns_none(self):
        assert _extract_youtube_id("https://vimeo.com/123456") is None

    def test_empty_string_returns_none(self):
        assert _extract_youtube_id("") is None


class TestExtractContent:
    """The transcript reply is read with services.llm.json_reply (#86)."""

    def _extract(self, reply):
        from apps.content.tasks import _extract_content_from_transcript

        with patch("apps.content.tasks._call_llm", return_value=reply):
            return _extract_content_from_transcript("Bonjour.", "Lesson")

    def test_plain_and_fenced_json(self):
        assert self._extract('{"key": "value"}') == {"key": "value"}
        assert self._extract('```json\n{"key": "value"}\n```') == {"key": "value"}
        assert self._extract('```\n{"key": "value"}\n```') == {"key": "value"}

    def test_a_list_or_invalid_json_raises(self):
        with pytest.raises(ValueError):
            self._extract("[1, 2, 3]")
        with pytest.raises(ValueError):
            self._extract("not valid json")


class TestCallLlm:
    def test_transcript_extraction_asks_for_writing_background_with_a_json_check(self):
        from apps.content.tasks import _call_llm

        with patch("services.llm.factory.create_llm_router") as factory:
            factory.return_value.generate.return_value = MagicMock(content="{}")
            _call_llm("prompt")

        assert factory.call_args.args == ("writing", "background")
        check = factory.call_args.kwargs["check"]
        assert check('```json\n{"vocabulary": []}\n```') is True
        assert check("not valid json") is False
        # The task reads keys of an object: a list or a number is no answer (#86).
        assert check("[1, 2, 3]") is False
        assert check('Voici: {"vocabulary": []}') is True
        assert factory.return_value.generate.call_args.kwargs["json"] is True
