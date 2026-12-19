"""News cards made on demand: apps/discover/news.py."""

import json
from unittest.mock import MagicMock, patch

import pytest

from apps.discover.news import generate_news_card


@pytest.mark.django_db
class TestGenerateNewsCard:
    @patch("apps.discover.news_fetcher.fetch_one_fresh_card")
    @patch("apps.discover.news.create_llm_router")
    def test_creates_news_card_from_llm(self, mock_create_router, mock_rss):
        # No RSS item available -> falls through to LLM-synthetic path.
        mock_rss.return_value = None
        mock_router = MagicMock()
        mock_router.generate.return_value = MagicMock(
            content=json.dumps(
                {
                    "title": "La France gagne la Coupe du Monde",
                    "summary": "France wins the World Cup in a thrilling final.",
                    "article_fr": "La France a remport\u00e9 la Coupe du Monde...",
                    "article_en": "France has won the World Cup...",
                    "key_vocabulary": [
                        {"french": "gagner", "english": "to win"},
                        {"french": "la coupe", "english": "the cup"},
                    ],
                }
            )
        )
        mock_create_router.return_value = mock_router

        card = generate_news_card()
        assert card is not None
        assert card.type == "news"
        assert card.content_json["article_fr"] is not None
        # Service maps both `vocabulary` and `key_vocabulary` onto a single
        # `vocabulary` key in the saved content_json.
        assert len(card.content_json["vocabulary"]) == 2

    @patch("apps.discover.news_fetcher.fetch_one_fresh_card")
    @patch("apps.discover.news.create_llm_router")
    def test_returns_curated_fallback_when_all_layers_fail(self, mock_create_router, mock_rss):
        # When RSS and LLM both fail, the service returns a curated mock
        # rather than None \u2014 this is the documented Layer 3 behaviour.
        mock_rss.return_value = None
        mock_create_router.side_effect = RuntimeError("No API key")
        card = generate_news_card()
        assert card is not None
        assert card.type == "news"


@pytest.mark.django_db
class TestNewsPool:
    @patch("apps.discover.news_fetcher.fetch_one_fresh_card", return_value=None)
    @patch("apps.discover.news.create_llm_router")
    def test_news_card_asks_for_light_background_with_a_json_check(self, factory, _rss):
        factory.return_value.generate.return_value = MagicMock(content='{"title": "T"}')

        generate_news_card()

        assert factory.call_args.args == ("light", "background")
        check = factory.call_args.kwargs["check"]
        assert check('{"title": "T"}') is True
        assert check("not json") is False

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
