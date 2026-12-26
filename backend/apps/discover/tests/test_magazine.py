"""The magazine articles of the News page: the loader, the order and every reader of news."""

import json
from datetime import timedelta
from io import StringIO
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from apps.discover.magazine import MAGAZINE_FILE
from apps.discover.models import DiscoverCard, UserDiscoverHistory
from apps.discover.retention import prune_discover_cards
from tests.factories import UserFactory

URL = "/api/news/"
ENTRIES = json.loads(MAGAZINE_FILE.read_text(encoding="utf-8"))["entries"]


def _seed(path=None, **options):
    out = StringIO()
    if path is not None:
        options["path"] = str(path)
    call_command("seed_journal_fr", stdout=out, **options)
    return out.getvalue()


def _file(tmp_path, entries):
    path = tmp_path / "journal.json"
    path.write_text(json.dumps({"entries": entries}), encoding="utf-8")
    return path


def _news(title, **kw):
    kw.setdefault("expires_at", timezone.now() + timedelta(days=3))
    kw.setdefault("topic", "culture")
    return DiscoverCard.objects.create(
        type="news", title=title, content_json={"article_fr": "Texte.", "source_name": "S"}, **kw
    )


def _card(slug):
    return DiscoverCard.objects.get(content_json__magazine_slug=slug)


def _get(user, **params):
    client = APIClient()
    client.force_authenticate(user=user)
    response = client.get(URL, params)
    assert response.status_code == 200
    return response.data


def _articles(user, **params):
    return _get(user, **params)["results"]["articles"]


# The loader


@pytest.mark.django_db
def test_the_loader_makes_a_card_that_never_expires_for_each_article():
    _seed()

    cards = DiscoverCard.objects.all()
    assert cards.count() == 36
    assert set(cards.values_list("type", "language", "expires_at", "source_url")) == {
        ("news", "fr", None, None)
    }
    entry = ENTRIES[0]
    card = _card(entry["slug"])
    assert (card.title, card.summary, card.topic, card.level) == (
        entry["title"],
        entry["summary"],
        entry["topic"],
        entry["level"],
    )
    for key in ("article_fr", "article_en", "vocabulary", "expressions", "grammar_points"):
        assert card.content_json[key] == entry[key]
    assert "source_name" not in card.content_json


@pytest.mark.django_db
def test_a_second_run_changes_nothing():
    _seed()
    before = list(DiscoverCard.objects.order_by("pk").values())
    out = _seed()
    assert list(DiscoverCard.objects.order_by("pk").values()) == before
    assert "0 created, 0 updated, 36 unchanged" in out


@pytest.mark.django_db
def test_a_changed_text_keeps_the_card_its_place_and_what_learners_have_seen(tmp_path):
    _seed(_file(tmp_path, ENTRIES[:2]))
    card = _card(ENTRIES[0]["slug"])
    history = UserDiscoverHistory.objects.create(user=UserFactory(), card=card, interacted=True)

    out = _seed(_file(tmp_path, [{**ENTRIES[0], "title": "Un autre titre"}, ENTRIES[1]]))

    changed = _card(ENTRIES[0]["slug"])
    assert (changed.pk, changed.title) == (card.pk, "Un autre titre")
    assert changed.generated_at == card.generated_at
    assert UserDiscoverHistory.objects.get().pk == history.pk
    assert "0 created, 1 updated, 1 unchanged" in out


@pytest.mark.django_db
def test_the_loader_never_touches_other_cards(tmp_path):
    news = _news(ENTRIES[0]["title"], source_url="https://example.org/a")
    word = DiscoverCard.objects.create(type="word", title=ENTRIES[0]["title"])
    before = list(DiscoverCard.objects.order_by("pk").values())
    _seed()
    _seed(_file(tmp_path, ENTRIES[:1]))
    after = DiscoverCard.objects.filter(pk__in=[news.pk, word.pk]).order_by("pk").values()
    assert list(after) == before


@pytest.mark.django_db
def test_an_article_no_longer_in_the_file_stays_and_is_named(tmp_path):
    _seed(_file(tmp_path, ENTRIES[:2]))
    out = _seed(_file(tmp_path, ENTRIES[:1]))
    assert _card(ENTRIES[1]["slug"])
    assert ENTRIES[1]["slug"] in out


@pytest.mark.django_db
def test_a_dry_run_writes_nothing():
    assert "36 created" in _seed(dry_run=True)
    assert not DiscoverCard.objects.exists()


@pytest.mark.django_db
def test_a_wrong_file_loads_nothing(tmp_path):
    bad = {**ENTRIES[1], "topic": "gossip"}
    with pytest.raises(CommandError, match=bad["slug"]):
        _seed(_file(tmp_path, [ENTRIES[0], bad]))
    with pytest.raises(CommandError, match="not found"):
        _seed(tmp_path / "missing.json")
    (tmp_path / "broken.json").write_text("{", encoding="utf-8")
    with pytest.raises(CommandError, match="Invalid JSON"):
        _seed(tmp_path / "broken.json")
    assert not DiscoverCard.objects.exists()


@pytest.mark.django_db
def test_the_prune_keeps_the_articles(settings):
    settings.RETENTION_DISCOVER_CARD_DAYS = 30
    _seed()
    DiscoverCard.objects.update(generated_at=timezone.now() - timedelta(days=4000))
    assert prune_discover_cards() == 0
    assert DiscoverCard.objects.count() == 36


@pytest.mark.django_db
def test_clearing_the_news_keeps_the_articles():
    _seed()
    _news("Fresh")
    with patch("apps.discover.management.commands.seed_news.generate_news_cards", return_value=[]):
        call_command("seed_news", clear=True, stdout=StringIO())
    assert DiscoverCard.objects.count() == 36
    _news("Fresh")
    with patch("apps.discover.news_fetcher.run_news_pipeline", return_value=(0, 0)):
        call_command("fetch_news", clear=True, stdout=StringIO())
    assert DiscoverCard.objects.count() == 36


# The list


@pytest.mark.django_db
def test_unread_news_leads_then_unread_magazine_articles_then_what_was_read():
    user = UserFactory()
    old = _news("Older than the load", generated_at=timezone.now() - timedelta(days=5))
    _seed()
    read_news = _news("Read, and newer than the load")
    kept = [_card(entry["slug"]) for entry in ENTRIES[:3]]
    read = [card for card in DiscoverCard.objects.exclude(pk=old.pk) if card not in kept]
    UserDiscoverHistory.objects.bulk_create(
        UserDiscoverHistory(user=user, card=card) for card in read
    )

    articles = _articles(user)

    assert articles[0]["id"] == old.pk
    assert {a["id"] for a in articles[1:4]} == {card.pk for card in kept}
    assert articles[4]["id"] == read_news.pk
    assert all(a["is_magazine"] for a in articles[5:])


@pytest.mark.django_db
def test_the_first_magazine_articles_are_at_the_learners_level_one_per_topic():
    _seed()
    user = UserFactory(proficiency_level="B2")
    articles = _articles(user)
    assert [a["level"] for a in articles[:9]] == ["B2"] * 9
    assert len({a["topic"] for a in articles[:9]}) == 9
    assert {a["level"] for a in articles[9:]} == {"B1", "C1"}

    seen = DiscoverCard.objects.get(pk=articles[0]["id"])
    UserDiscoverHistory.objects.create(user=user, card=seen)
    assert seen.pk not in [a["id"] for a in _articles(user)]  # after the 35 unread ones


@pytest.mark.django_db
def test_two_pages_hold_every_article_once():
    _seed()
    news = [_news(f"N{i}").pk for i in range(3)]
    user = UserFactory()
    pages = [_get(user, page=page) for page in (1, 2)]
    ids = [a["id"] for page in pages for a in page["results"]["articles"]]
    assert [page["count"] for page in pages] == [39, 39]
    assert len(ids) == len(set(ids)) == 39
    assert set(ids[:3]) == set(news)
    assert pages[1]["next"] is None


@pytest.mark.django_db
def test_a_topic_shows_its_news_then_its_magazine_articles():
    _seed()
    news = _news("Culture", topic="culture")
    _news("Sports", topic="sports")
    data = _get(UserFactory(), topic="culture")
    articles = data["results"]["articles"]
    assert data["count"] == 5
    assert articles[0]["id"] == news.pk
    assert {a["topic"] for a in articles} == {"culture"}
    counts = {row["topic"]: row["count"] for row in data["results"]["topics"]}
    assert (counts["culture"], counts["sports"], counts["science"]) == (5, 5, 4)


@pytest.mark.django_db
def test_the_article_says_that_it_is_a_magazine_article():
    _seed()
    card, news = _card(ENTRIES[0]["slug"]), _news("Fresh")
    client = APIClient()
    client.force_authenticate(user=UserFactory())
    detail = client.get(f"{URL}{card.pk}/").data
    assert detail["is_magazine"] is True
    assert (detail["source_name"], detail["source_url"]) == ("", None)
    assert client.get(f"{URL}{news.pk}/").data["is_magazine"] is False


@pytest.mark.django_db
def test_learners_of_english_see_nothing_new():
    _seed()
    user = UserFactory(target_language="en")
    data = _get(user)
    assert (data["count"], data["results"]["topics"]) == (0, [])
    client = APIClient()
    client.force_authenticate(user=user)
    assert client.get(f"{URL}{_card(ENTRIES[0]['slug']).pk}/").status_code == 404


@pytest.mark.django_db
def test_the_magazine_costs_the_list_no_query():
    user = UserFactory()
    _news("Fresh")

    def queries():
        with CaptureQueriesContext(connection) as ctx:
            _get(user)
        return len(ctx)

    before = queries()
    _seed()
    assert queries() == before


@pytest.mark.django_db
def test_generate_more_still_fetches_when_the_magazine_is_there():
    _seed()
    client = APIClient()
    user = UserFactory()
    client.force_authenticate(user=user)
    link = "https://example.org/a"
    feed = SimpleNamespace(
        bozo=False, entries=[{"link": link, "title": "Un titre", "summary": "Un texte."}]
    )
    adapted = {"title": "Un titre simple", "article_fr": "Un texte.", "article_en": "A text."}
    with (
        patch("feedparser.parse", return_value=feed),
        patch("apps.discover.news_fetcher.adapt_news_for_learners", return_value=adapted),
    ):
        response = client.post("/api/news/generate/", {"topic": "culture"}, format="json")

    assert response.status_code == 201
    assert [card["is_magazine"] for card in response.data["cards"]] == [False]
    card = DiscoverCard.objects.get(source_url=link)
    assert _articles(user)[0]["id"] == card.pk
