"""News cards made on demand: apps/discover/news.py.

News is RSS only: a card is a real headline rewritten for learners, and
nothing is invented when the feeds or the model give nothing.
"""

from unittest.mock import patch

import pytest

from apps.discover import news
from apps.discover.models import DiscoverCard
from apps.discover.sources import RSS_SOURCES, sources_for


def _item(n=1, topic="world"):
    return {
        "source_id": f"src-{n}",
        "source_name": "Source",
        "topic": topic,
        "level": "B2",
        "title": f"Titre {n}",
        "summary": "Resume.",
        "source_url": f"https://ex.test/article-{n}",
        "published": None,
    }


ADAPTED = {
    "title": "Un titre reecrit",
    "summary": "A summary.",
    "topic": "world",
    "level": "B1",
    "article_fr": "Un article.",
    "article_en": "An article.",
    "vocabulary": [],
    "expressions": [],
    "grammar_points": [],
}


@pytest.fixture
def no_model():
    """Any model call fails the test: news never asks a model to write an article."""
    # news_fetcher imported the name, so the binding there is the one to patch.
    with (
        patch("apps.discover.news_fetcher.create_llm_router", side_effect=AssertionError("model")),
        patch("services.llm.factory.create_llm_router", side_effect=AssertionError("model")),
    ):
        yield


@pytest.mark.django_db
class TestGenerateNewsCards:
    def test_makes_cards_from_fresh_rss_items(self):
        with (
            patch.object(news.news_fetcher, "fetch_real_news", return_value=[_item(1), _item(2)]),
            patch.object(news.news_fetcher, "adapt_news_for_learners", return_value=ADAPTED),
        ):
            cards = news.generate_news_cards(language="fr", count=2)

        assert [c.source_url for c in cards] == [
            "https://ex.test/article-1",
            "https://ex.test/article-2",
        ]
        assert all(c.type == "news" and c.language == "fr" for c in cards)

    def test_stops_at_the_requested_count(self):
        items = [_item(1), _item(2), _item(3)]
        with (
            patch.object(news.news_fetcher, "fetch_real_news", return_value=items),
            patch.object(
                news.news_fetcher, "adapt_news_for_learners", return_value=ADAPTED
            ) as adapt,
        ):
            cards = news.generate_news_cards(language="fr", count=1)
        assert len(cards) == 1
        assert adapt.call_count == 1

    def test_fetches_the_feeds_once_for_several_cards(self):
        with (
            patch.object(
                news.news_fetcher, "fetch_real_news", return_value=[_item(1), _item(2)]
            ) as fetch,
            patch.object(news.news_fetcher, "adapt_news_for_learners", return_value=ADAPTED),
        ):
            news.generate_news_cards(language="fr", count=2)
        assert fetch.call_count == 1

    def test_a_single_source_topic_still_makes_count_cards(self):
        from types import SimpleNamespace

        [source] = sources_for("fr", "sports")  # one French sports feed
        entries = [{"link": f"https://ex.test/s{i}", "title": f"Sport {i}"} for i in range(5)]
        feed = SimpleNamespace(bozo=False, entries=entries, bozo_exception=None)
        with (
            patch("feedparser.parse", return_value=feed) as parse,
            patch.object(news.news_fetcher, "adapt_news_for_learners", return_value=ADAPTED),
        ):
            cards = news.generate_news_cards(language="fr", topic="sports", count=3)
        assert len(cards) == 3
        assert parse.call_count == 1
        assert parse.call_args.args[0] == source["url"]

    def test_a_failed_rewrite_then_a_good_one_still_makes_a_card(self):
        with (
            patch.object(news.news_fetcher, "fetch_real_news", return_value=[_item(1), _item(2)]),
            patch.object(news.news_fetcher, "adapt_news_for_learners", side_effect=[None, ADAPTED]),
        ):
            cards = news.generate_news_cards(language="fr", count=1)
        assert [c.source_url for c in cards] == ["https://ex.test/article-2"]

    def test_rewrite_attempts_are_capped_at_twice_the_count(self):
        items = [_item(i) for i in range(10)]
        with (
            patch.object(news.news_fetcher, "fetch_real_news", return_value=items),
            patch.object(news.news_fetcher, "adapt_news_for_learners", return_value=None) as adapt,
        ):
            assert news.generate_news_cards(language="fr", count=2) == []
        assert adapt.call_count == 4

    def test_reads_as_many_items_per_source_as_cards_asked(self):
        with patch.object(news.news_fetcher, "fetch_real_news", return_value=[]) as fetch:
            news.generate_news_cards(language="fr", count=3)
        assert fetch.call_args.kwargs["limit_per_source"] == 3

    def test_no_fresh_item_makes_no_card(self, no_model):
        with patch.object(news.news_fetcher, "fetch_real_news", return_value=[]):
            assert news.generate_news_cards(language="fr", count=3) == []
        assert not DiscoverCard.objects.exists()

    def test_a_failed_rewrite_makes_no_invented_card(self, no_model):
        with (
            patch.object(news.news_fetcher, "fetch_real_news", return_value=[_item(1)]),
            patch.object(news.news_fetcher, "adapt_news_for_learners", return_value=None),
        ):
            assert news.generate_news_cards(language="fr", count=1) == []
        assert not DiscoverCard.objects.exists()

    def test_a_feed_error_makes_no_card_and_logs_only_its_type(self, no_model, caplog):
        with patch.object(
            news.news_fetcher, "fetch_real_news", side_effect=RuntimeError("detail-xyz")
        ):
            assert news.generate_news_cards(language="fr", count=1) == []
        logged = " ".join(r.getMessage() for r in caplog.records)
        assert "detail-xyz" not in logged
        assert "RuntimeError" in logged

    @pytest.mark.parametrize("language", ["de", "es"])
    def test_languages_without_rss_sources_make_nothing(self, language, no_model):
        with patch.object(news.news_fetcher, "fetch_real_news") as fetch:
            assert news.generate_news_cards(language=language, count=3) == []
        fetch.assert_not_called()
        assert not DiscoverCard.objects.exists()

    @pytest.mark.parametrize("language", ["fr", "en"])
    def test_a_language_reads_only_its_own_sources(self, language):
        with patch.object(news.news_fetcher, "fetch_real_news", return_value=[]) as fetch:
            news.generate_news_cards(language=language)
        sources = fetch.call_args.kwargs["sources"]
        assert sources
        assert {s["language"] for s in sources} == {language}
        assert sources == sources_for(language)

    @pytest.mark.parametrize("language, topic", [("fr", "sports"), ("en", "science")])
    def test_a_known_topic_reads_its_sources_in_that_language(self, language, topic):
        with patch.object(news.news_fetcher, "fetch_real_news", return_value=[]) as fetch:
            news.generate_news_cards(language=language, topic=topic)
        sources = fetch.call_args.kwargs["sources"]
        assert sources == sources_for(language, topic)
        assert {(s["language"], s["topic"]) for s in sources} == {(language, topic)}

    @pytest.mark.parametrize("topic", [None, "", "nope", ["sports"]])
    def test_a_missing_or_unknown_topic_reads_every_source_of_the_language(self, topic):
        with patch.object(news.news_fetcher, "fetch_real_news", return_value=[]) as fetch:
            news.generate_news_cards(language="en", topic=topic)
        assert fetch.call_args.kwargs["sources"] == sources_for("en")

    def test_an_english_card_is_saved_in_english(self):
        item = {**_item(1), "language": "en"}
        with (
            patch.object(news.news_fetcher, "fetch_real_news", return_value=[item]),
            patch.object(news.news_fetcher, "adapt_news_for_learners", return_value=ADAPTED),
        ):
            [card] = news.generate_news_cards(language="en")
        assert card.language == "en"

    def test_the_language_is_required(self):
        with pytest.raises(TypeError):
            news.generate_news_cards()


def test_no_invented_article_is_left_in_the_code():
    assert not hasattr(news, "_curated_news_mock")
    assert not hasattr(news, "generate_news_card")


@pytest.mark.django_db
@pytest.mark.parametrize("args, language", [((), "fr"), (("--language", "en"), "en")])
def test_seed_news_asks_rss_for_one_card_per_topic(args, language):
    from io import StringIO

    from django.core.management import call_command

    from apps.discover.models import NEWS_TOPIC_SLUGS

    with patch(
        "apps.discover.management.commands.seed_news.generate_news_cards", return_value=[]
    ) as generate:
        call_command("seed_news", *args, stdout=StringIO())

    topics = sorted(c.kwargs["topic"] for c in generate.call_args_list)
    assert topics == sorted(NEWS_TOPIC_SLUGS - {"misc"})
    assert {c.kwargs["language"] for c in generate.call_args_list} == {language}


def test_every_rss_source_topic_is_a_known_slug():
    from apps.discover.models import NEWS_TOPIC_SLUGS

    assert {s["topic"] for s in RSS_SOURCES} <= NEWS_TOPIC_SLUGS


def test_every_rss_source_is_well_formed():
    from apps.users.constants import LANGUAGE_CODES

    ids = [s["id"] for s in RSS_SOURCES]
    assert len(ids) == len(set(ids))
    for s in RSS_SOURCES:
        assert s["language"] in LANGUAGE_CODES
        assert s["url"].startswith("https://")
        assert s["name"]
    # English learners have sources of their own (3 to 5 feeds).
    assert 3 <= len(sources_for("en")) <= 5
