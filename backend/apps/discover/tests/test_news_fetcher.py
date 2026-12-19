"""Direct tests of apps/discover/news_fetcher.py. Feeds are never fetched for real."""

from unittest.mock import MagicMock, patch

import pytest


@pytest.mark.django_db
class TestAdaptNewsForLearners:
    @patch("apps.discover.news_fetcher.create_llm_router")
    def test_news_adaptation_asks_for_light_background_with_a_json_check(self, factory):
        from apps.discover.news_fetcher import adapt_news_for_learners

        factory.return_value.generate.return_value = MagicMock(content='{"title": "T"}')
        item = {
            "source_name": "Source",
            "source_id": "src-1",
            "topic": "world",
            "title": "Titre",
            "summary": "",
        }

        adapt_news_for_learners(item)

        assert factory.call_args.args == ("light", "background")
        check = factory.call_args.kwargs["check"]
        assert check('```json\n{"title": "T"}\n```') is True
        assert check("not json") is False

    @patch("apps.discover.news_fetcher.create_llm_router")
    def test_unparseable_adaptation_logs_no_reply_text(self, factory, caplog):
        from apps.discover.news_fetcher import adapt_news_for_learners

        factory.return_value.generate.return_value = MagicMock(content="SECRET-REPLY {")
        item = {
            "source_name": "Source",
            "source_id": "src-1",
            "topic": "world",
            "title": "Titre",
            "summary": "",
        }

        assert adapt_news_for_learners(item) is None

        logged = " ".join(r.getMessage() for r in caplog.records)
        assert "SECRET-REPLY" not in logged
        assert "JsonReplyError" in logged
