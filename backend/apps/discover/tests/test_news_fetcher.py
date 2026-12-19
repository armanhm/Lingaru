"""Direct tests of apps/discover/news_fetcher.py. Feeds are never fetched for real."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

from apps.discover import news_fetcher
from apps.discover.models import DiscoverCard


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


# ---- fetch_real_news (feedparser.parse is always patched) ---------------------


def _feed(*entries, bozo=False):
    return SimpleNamespace(bozo=bozo, entries=list(entries), bozo_exception=None)


def _entry(n, **extra):
    return {"link": f"https://ex.test/{n}", "title": f"Titre {n}", **extra}


def _source(source_id="s", **extra):
    return {
        "id": source_id,
        "name": f"Source {source_id}",
        "url": f"https://feed.test/{source_id}",
        **extra,
    }


@pytest.mark.django_db
class TestFetchRealNews:
    def test_one_item_per_source_and_three_from_a_preferred_one(self):
        feeds = {
            "https://feed.test/a": _feed(*[_entry(f"a{i}") for i in range(5)]),
            "https://feed.test/p": _feed(*[_entry(f"p{i}") for i in range(5)]),
        }
        sources = [_source("a"), _source("p", preferred=True)]
        with patch("feedparser.parse", side_effect=lambda url, **kw: feeds[url]):
            items = news_fetcher.fetch_real_news(sources=sources)
        by_source = sorted(i["source_id"] for i in items)
        assert by_source == ["a", "p", "p", "p"]

    def test_limit_per_source_overrides_the_defaults(self):
        feed = _feed(*[_entry(i) for i in range(5)])
        with patch("feedparser.parse", return_value=feed):
            items = news_fetcher.fetch_real_news(
                sources=[_source(preferred=True)], limit_per_source=2
            )
        assert len(items) == 2

    def test_builds_a_clean_item(self):
        entry = _entry(
            1,
            title="<b>Un   titre</b>",
            summary="<p>Un <i>resume</i>.</p>",
            published_parsed=(2026, 12, 18, 9, 30, 0, 4, 352, 0),
        )
        src = _source("s", topic="sports", level="B1")
        with patch("feedparser.parse", return_value=_feed(entry)):
            [item] = news_fetcher.fetch_real_news(sources=[src])
        assert item == {
            "source_id": "s",
            "source_name": "Source s",
            "language": "fr",
            "topic": "sports",
            "level": "B1",
            "title": "Un titre",
            "summary": "Un resume.",
            "source_url": "https://ex.test/1",
            "published": datetime(2026, 12, 18, 9, 30, tzinfo=UTC),
        }

    def test_caps_the_title_and_summary_sent_to_the_model(self):
        entry = _entry(1, title="t" * 1000, description="s" * 5000)
        with patch("feedparser.parse", return_value=_feed(entry)):
            [item] = news_fetcher.fetch_real_news(sources=[_source()])
        assert len(item["title"]) == 280
        assert len(item["summary"]) == news_fetcher.SUMMARY_TRIM_CHARS

    def test_skips_entries_without_link_or_title(self):
        entries = [{"title": "No link"}, {"link": "https://ex.test/x", "title": "  "}, _entry(2)]
        with patch("feedparser.parse", return_value=_feed(*entries)):
            items = news_fetcher.fetch_real_news(sources=[_source()], limit_per_source=5)
        assert [i["source_url"] for i in items] == ["https://ex.test/2"]

    def test_a_broken_or_failing_source_is_skipped(self):
        feeds = {
            "https://feed.test/bad": _feed(bozo=True),
            "https://feed.test/good": _feed(_entry(1)),
        }

        def parse(url, **kw):
            if url == "https://feed.test/down":
                raise OSError("unreachable")
            return feeds[url]

        sources = [_source("down"), _source("bad"), _source("good")]
        with patch("feedparser.parse", side_effect=parse):
            items = news_fetcher.fetch_real_news(sources=sources)
        assert [i["source_id"] for i in items] == ["good"]

    def test_an_undated_entry_has_no_published_date(self):
        with patch("feedparser.parse", return_value=_feed(_entry(1))):
            [item] = news_fetcher.fetch_real_news(sources=[_source()])
        assert item["published"] is None


# ---- save_adapted_card -------------------------------------------------------


def _item(**extra):
    return {
        "source_id": "lemonde-une",
        "source_name": "Le Monde",
        "topic": "society",
        "level": "B2",
        "title": "Titre original",
        "summary": "",
        "source_url": "https://www.lemonde.fr/article/1",
        "published": datetime(2026, 12, 18, 9, 30, tzinfo=UTC),
        **extra,
    }


@pytest.mark.django_db
class TestSaveAdaptedCard:
    def test_saves_a_news_card_with_its_source(self):
        card = news_fetcher.save_adapted_card(
            _item(), {"title": "Titre", "summary": "S", "topic": "culture", "level": "b1"}
        )
        card.refresh_from_db()
        assert card.type == "news"
        assert card.language == "fr"
        assert card.topic == "culture"
        assert card.level == "B1"
        assert card.source_url == "https://www.lemonde.fr/article/1"
        assert card.content_json["source_domain"] == "lemonde.fr"
        assert card.content_json["source_name"] == "Le Monde"
        assert card.expires_at - card.generated_at == timedelta(days=7)

    def test_stores_the_published_date(self):
        card = news_fetcher.save_adapted_card(_item(), {"title": "T"})
        card.refresh_from_db()
        assert card.content_json["published_at"] == "2026-12-18T09:30:00+00:00"

    def test_an_undated_item_stores_no_published_date(self):
        card = news_fetcher.save_adapted_card(_item(published=None), {"title": "T"})
        assert card.content_json["published_at"] is None

    def test_clamps_a_long_title_to_the_column(self):
        card = news_fetcher.save_adapted_card(_item(), {"title": "x" * 900})
        assert len(card.title) == DiscoverCard._meta.get_field("title").max_length

    @pytest.mark.parametrize("title", [None, "", 42, ["a"]])
    def test_a_missing_or_odd_title_falls_back_to_the_headline(self, title):
        card = news_fetcher.save_adapted_card(_item(), {"title": title})
        assert card.title == "Titre original"

    @pytest.mark.parametrize(
        "level, expected",
        [("C1", "C1"), ("b2", "B2"), ("Z9", "B2"), ("", "B2"), (7, "B2"), ("B1+", "B1")],
    )
    def test_validates_the_level(self, level, expected):
        card = news_fetcher.save_adapted_card(_item(), {"title": "T", "level": level})
        assert card.level == expected

    def test_an_invalid_source_level_falls_back_to_b1(self):
        card = news_fetcher.save_adapted_card(_item(level="??"), {"title": "T", "level": "nope"})
        assert card.level == "B1"

    @pytest.mark.parametrize("topic", ["weather", "", None, ["sports"]])
    def test_an_invalid_topic_falls_back_to_the_source_topic(self, topic):
        card = news_fetcher.save_adapted_card(_item(), {"title": "T", "topic": topic})
        assert card.topic == "society"

    def test_an_empty_rewrite_saves_nothing(self):
        assert news_fetcher.save_adapted_card(_item(), {}) is None
        assert not DiscoverCard.objects.exists()


# ---- run_news_pipeline -------------------------------------------------------


@pytest.mark.django_db
class TestRunNewsPipeline:
    def test_counts_created_and_skipped(self):
        items = [_item(source_url=f"https://ex.test/{i}") for i in range(3)]
        replies = [{"title": "A"}, None, {"title": "C"}]
        with (
            patch.object(news_fetcher, "fetch_real_news", return_value=items),
            patch.object(news_fetcher, "adapt_news_for_learners", side_effect=replies),
        ):
            assert news_fetcher.run_news_pipeline() == (2, 1)
        assert DiscoverCard.objects.filter(type="news").count() == 2

    def test_max_total_caps_the_model_calls(self):
        items = [_item(source_url=f"https://ex.test/{i}") for i in range(5)]
        with (
            patch.object(news_fetcher, "fetch_real_news", return_value=items),
            patch.object(
                news_fetcher, "adapt_news_for_learners", return_value={"title": "T"}
            ) as adapt,
        ):
            assert news_fetcher.run_news_pipeline(max_total=2) == (2, 0)
        assert adapt.call_count == 2

    def test_a_save_failure_is_skipped(self):
        with (
            patch.object(news_fetcher, "fetch_real_news", return_value=[_item()]),
            patch.object(news_fetcher, "adapt_news_for_learners", return_value={"title": "T"}),
            patch.object(news_fetcher, "save_adapted_card", side_effect=RuntimeError("db")),
        ):
            assert news_fetcher.run_news_pipeline() == (0, 1)

    def test_no_fresh_item_calls_no_model(self):
        with (
            patch.object(news_fetcher, "fetch_real_news", return_value=[]),
            patch.object(news_fetcher, "adapt_news_for_learners") as adapt,
        ):
            assert news_fetcher.run_news_pipeline() == (0, 0)
        adapt.assert_not_called()


# ---- English sources (#99) ---------------------------------------------------


@pytest.mark.django_db
class TestEnglishSources:
    def test_an_item_carries_its_sources_language(self):
        sources = [_source("f", language="fr"), _source("e", language="en")]
        feeds = {
            "https://feed.test/f": _feed(_entry("f")),
            "https://feed.test/e": _feed(_entry("e")),
        }
        with patch("feedparser.parse", side_effect=lambda url, **kw: feeds[url]):
            items = news_fetcher.fetch_real_news(sources=sources)
        assert {i["source_id"]: i["language"] for i in items} == {"f": "fr", "e": "en"}

    def test_an_english_item_is_saved_as_an_english_card(self):
        card = news_fetcher.save_adapted_card(_item(language="en"), {"title": "T"})
        assert card.language == "en"

    @pytest.mark.parametrize("language, marker", [("fr", "French"), ("en", "English")])
    def test_the_rewrite_prompt_follows_the_items_language(self, language, marker):
        with patch("apps.discover.news_fetcher.create_llm_router") as factory:
            factory.return_value.generate.return_value = MagicMock(content='{"title": "T"}')
            news_fetcher.adapt_news_for_learners({**_item(language=language), "summary": ""})
        kwargs = factory.return_value.generate.call_args.kwargs
        assert f"real {marker} news headlines" in kwargs["system_prompt"]
        assert f"learner of {marker}" in kwargs["messages"][0]["content"]

    def test_the_pipeline_caps_each_language_separately(self):
        items = [_item(source_url=f"https://ex.test/fr{i}") for i in range(3)] + [
            _item(source_url=f"https://ex.test/en{i}", language="en") for i in range(3)
        ]
        with (
            patch.object(news_fetcher, "fetch_real_news", return_value=items),
            patch.object(news_fetcher, "adapt_news_for_learners", return_value={"title": "T"}),
        ):
            assert news_fetcher.run_news_pipeline(max_total=2) == (4, 0)
        assert DiscoverCard.objects.filter(language="fr").count() == 2
        assert DiscoverCard.objects.filter(language="en").count() == 2
