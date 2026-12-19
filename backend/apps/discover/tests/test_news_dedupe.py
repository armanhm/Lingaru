"""The news fetcher must dedupe against stored URLs without loading them all."""

from types import SimpleNamespace
from unittest.mock import patch

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.discover import news_fetcher
from apps.discover.models import DiscoverCard


def _news(url, **kw):
    return DiscoverCard.objects.create(type="news", title="t", source_url=url, **kw)


@pytest.mark.django_db
class TestExistingSourceUrls:
    def test_returns_only_the_candidates_already_stored(self):
        _news("https://ex.test/a")
        _news("https://ex.test/old-unrelated")
        found = news_fetcher._existing_source_urls(["https://ex.test/a", "https://ex.test/new"])
        assert found == {"https://ex.test/a"}

    def test_ignores_non_news_cards_and_blank_urls(self):
        DiscoverCard.objects.create(type="word", title="w", source_url="https://ex.test/w")
        _news("")
        assert news_fetcher._existing_source_urls(["https://ex.test/w", ""]) == set()

    def test_no_candidates_runs_no_query(self):
        with CaptureQueriesContext(connection) as ctx:
            assert news_fetcher._existing_source_urls([]) == set()
        assert len(ctx) == 0

    def test_many_candidates_are_chunked(self):
        _news("https://ex.test/1")
        urls = [f"https://ex.test/{i}" for i in range(1, 1201)]
        with CaptureQueriesContext(connection) as ctx:
            found = news_fetcher._existing_source_urls(urls)
        assert found == {"https://ex.test/1"}
        assert len(ctx) == 3  # 500 + 500 + 200


@pytest.mark.django_db
def test_fetch_skips_stored_links_and_never_scans_the_table():
    _news("https://ex.test/stored")
    _news("https://ex.test/other-stored")
    entries = [
        {"link": "https://ex.test/stored", "title": "Old"},
        {"link": "https://ex.test/fresh", "title": "Fresh"},
        {"link": "https://ex.test/fresh", "title": "Fresh again"},
    ]
    feed = SimpleNamespace(bozo=False, entries=entries)
    sources = [{"id": "s", "name": "S", "url": "https://feed.test/rss"}]

    with patch("feedparser.parse", return_value=feed):
        with CaptureQueriesContext(connection) as ctx:
            items = news_fetcher.fetch_real_news(sources=sources, limit_per_source=5)

    assert [i["source_url"] for i in items] == ["https://ex.test/fresh"]
    assert len(ctx) == 1
    assert "IN (" in ctx.captured_queries[0]["sql"]
