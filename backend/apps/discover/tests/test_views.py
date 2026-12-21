from datetime import timedelta
from unittest.mock import MagicMock, patch

import pytest
from django.utils import timezone

from apps.discover.models import DiscoverCard, UserDiscoverHistory
from apps.gamification.models import UserStats


@pytest.fixture
def auth_client(api_client, user):
    api_client.force_authenticate(user=user)
    return api_client


@pytest.fixture
def sample_cards(db):
    now = timezone.now()
    cards = []
    for i, card_type in enumerate(["word", "grammar", "trivia", "news"]):
        card = DiscoverCard.objects.create(
            type=card_type,
            title=f"Card {i}",
            summary=f"Summary {i}",
            content_json={"data": f"content_{i}"},
            generated_at=now - timedelta(hours=i),
            expires_at=now + timedelta(hours=24),
        )
        cards.append(card)
    return cards


@pytest.mark.django_db
class TestFeedEndpoint:
    def test_unauthenticated_returns_401(self, api_client):
        resp = api_client.get("/api/discover/feed/")
        assert resp.status_code == 401

    def test_returns_cards(self, auth_client, sample_cards):
        resp = auth_client.get("/api/discover/feed/")
        assert resp.status_code == 200
        data = resp.json()
        assert "results" in data
        # /api/discover/feed/ excludes news cards (news has its own surface
        # at /api/news/), so only word + grammar + trivia are returned.
        assert len(data["results"]) == 3
        types = {r["type"] for r in data["results"]}
        assert "news" not in types

    def test_unseen_cards_come_first(self, auth_client, user, sample_cards):
        # Mark the newest card (index 0) as seen
        UserDiscoverHistory.objects.create(user=user, card=sample_cards[0])

        resp = auth_client.get("/api/discover/feed/")
        data = resp.json()
        results = data["results"]

        # The first 3 results should be unseen cards
        seen_ids = {sample_cards[0].pk}
        unseen_results = [r for r in results if r["id"] not in seen_ids]
        seen_results = [r for r in results if r["id"] in seen_ids]

        # Unseen cards appear before seen cards
        if unseen_results and seen_results:
            first_unseen_idx = next(i for i, r in enumerate(results) if r["id"] not in seen_ids)
            last_seen_idx = max(i for i, r in enumerate(results) if r["id"] in seen_ids)
            assert first_unseen_idx < last_seen_idx

    def test_includes_expired_cards(self, auth_client, db):
        # Discover used to filter out expired cards which left the surface
        # near-empty after a week. Expired cards now stay visible (the
        # `seen` ordering already pushes consumed content to the bottom).
        now = timezone.now()
        DiscoverCard.objects.create(
            type="word",
            title="Expired",
            content_json={},
            generated_at=now - timedelta(hours=48),
            expires_at=now - timedelta(hours=1),
        )
        DiscoverCard.objects.create(
            type="word",
            title="Active",
            content_json={},
            generated_at=now,
            expires_at=now + timedelta(hours=24),
        )

        resp = auth_client.get("/api/discover/feed/")
        data = resp.json()
        titles = [r["title"] for r in data["results"]]
        assert "Active" in titles
        assert "Expired" in titles

    def test_includes_cards_with_no_expiry(self, auth_client, db):
        DiscoverCard.objects.create(
            type="trivia",
            title="No Expiry",
            content_json={},
            expires_at=None,
        )
        resp = auth_client.get("/api/discover/feed/")
        data = resp.json()
        assert len(data["results"]) == 1

    def test_marks_seen_and_interacted_fields(self, auth_client, user, sample_cards):
        UserDiscoverHistory.objects.create(
            user=user,
            card=sample_cards[0],
            interacted=False,
        )
        UserDiscoverHistory.objects.create(
            user=user,
            card=sample_cards[1],
            interacted=True,
        )

        resp = auth_client.get("/api/discover/feed/")
        data = resp.json()
        results_by_id = {r["id"]: r for r in data["results"]}

        assert results_by_id[sample_cards[0].pk]["seen"] is True
        assert results_by_id[sample_cards[0].pk]["interacted"] is False
        assert results_by_id[sample_cards[1].pk]["seen"] is True
        assert results_by_id[sample_cards[1].pk]["interacted"] is True
        assert results_by_id[sample_cards[2].pk]["seen"] is False


@pytest.mark.django_db
class TestGenerateMoreEndpoint:
    def test_unauthenticated_returns_401(self, api_client):
        resp = api_client.post("/api/discover/generate-more/")
        assert resp.status_code == 401

    @patch("apps.discover.views.generate_learner_cards")
    def test_generates_and_returns_cards(self, mock_generate, auth_client, user):
        now = timezone.now()
        mock_generate.return_value = [
            DiscoverCard.objects.create(type="word", title="New Word", generated_at=now),
            DiscoverCard.objects.create(type="trivia", title="New Trivia", generated_at=now),
        ]

        resp = auth_client.post("/api/discover/generate-more/")
        assert resp.status_code == 200
        data = resp.json()
        assert data["rounds"] == 3  # DEFAULT_ROUNDS
        assert data["generated"] == 2
        assert [c["title"] for c in data["cards"]] == ["New Word", "New Trivia"]
        mock_generate.assert_called_once_with(user, rounds=3)

    @patch("apps.discover.views.generate_learner_cards", return_value=[])
    def test_respects_rounds_param(self, mock_generate, auth_client, user):
        resp = auth_client.post("/api/discover/generate-more/", {"rounds": 2}, format="json")
        assert resp.status_code == 200
        assert resp.json()["rounds"] == 2
        mock_generate.assert_called_once_with(user, rounds=2)

    @patch("apps.discover.views.generate_learner_cards", return_value=[])
    def test_caps_rounds_at_max(self, mock_generate, auth_client):
        resp = auth_client.post("/api/discover/generate-more/", {"rounds": 999}, format="json")
        assert resp.status_code == 200
        assert resp.json()["rounds"] == 5  # MAX_ROUNDS

    @patch("apps.discover.views.generate_learner_cards", return_value=[])
    def test_returns_empty_when_generation_fails(self, mock_generate, auth_client):
        resp = auth_client.post("/api/discover/generate-more/")
        assert resp.status_code == 200
        data = resp.json()
        assert data["generated"] == 0
        assert data["cards"] == []


@pytest.mark.django_db
class TestInteractEndpoint:
    def test_unauthenticated_returns_401(self, api_client, sample_cards):
        resp = api_client.post(f"/api/discover/cards/{sample_cards[0].pk}/interact/")
        assert resp.status_code == 401

    def test_interact_creates_history_and_awards_xp(self, auth_client, user, sample_cards):
        resp = auth_client.post(f"/api/discover/cards/{sample_cards[0].pk}/interact/")
        assert resp.status_code == 200
        data = resp.json()
        assert data["xp_awarded"] == 3

        # History created
        history = UserDiscoverHistory.objects.get(user=user, card=sample_cards[0])
        assert history.interacted is True

    def test_interact_idempotent_no_double_xp(self, auth_client, user, sample_cards):
        url = f"/api/discover/cards/{sample_cards[0].pk}/interact/"
        resp1 = auth_client.post(url)
        assert resp1.json()["xp_awarded"] == 3

        resp2 = auth_client.post(url)
        assert resp2.json()["xp_awarded"] == 0
        assert resp2.json()["already_interacted"] is True

    def test_interact_nonexistent_card_returns_404(self, auth_client):
        resp = auth_client.post("/api/discover/cards/99999/interact/")
        assert resp.status_code == 404

    def test_interact_also_marks_seen(self, auth_client, user, sample_cards):
        auth_client.post(f"/api/discover/cards/{sample_cards[0].pk}/interact/")
        history = UserDiscoverHistory.objects.get(user=user, card=sample_cards[0])
        assert history.seen_at is not None
        assert history.interacted is True


@pytest.mark.django_db
class TestNewsGenerateEndpoint:
    def test_unauthenticated_returns_401(self, api_client):
        assert api_client.post("/api/news/generate/").status_code == 401

    @patch("apps.discover.views.generate_news_cards")
    def test_passes_the_learners_language_topic_and_count(self, generate, auth_client, user):
        user.target_language = "en"
        user.save(update_fields=["target_language"])
        generate.return_value = []

        auth_client.post("/api/news/generate/", {"topic": "sports", "count": 2}, format="json")

        generate.assert_called_once_with(language="en", topic="sports", count=2)

    @patch("apps.discover.views.generate_news_cards")
    def test_count_is_clamped(self, generate, auth_client):
        generate.return_value = []
        auth_client.post("/api/news/generate/", {"count": 99}, format="json")
        assert generate.call_args.kwargs["count"] == 5
        auth_client.post("/api/news/generate/", {"count": "x"}, format="json")
        assert generate.call_args.kwargs["count"] == 3

    @patch("apps.discover.views.generate_news_cards")
    def test_returns_the_new_cards(self, generate, auth_client):
        generate.return_value = [
            DiscoverCard.objects.create(type="news", title="Vrai", source_url="https://ex.test/a")
        ]
        resp = auth_client.post("/api/news/generate/")
        assert resp.status_code == 201
        assert resp.json()["generated"] == 1
        assert resp.json()["cards"][0]["title"] == "Vrai"

    def test_an_english_learner_reads_only_english_sources(self, auth_client, user):
        user.target_language = "en"
        user.save(update_fields=["target_language"])
        with patch("apps.discover.news_fetcher.fetch_real_news", return_value=[]) as fetch:
            resp = auth_client.post("/api/news/generate/")
        assert resp.status_code == 503
        assert {s["language"] for s in fetch.call_args.kwargs["sources"]} == {"en"}
        assert not DiscoverCard.objects.exists()

    def test_nothing_fresh_is_an_honest_503_and_no_card(self, auth_client):
        with patch("apps.discover.news_fetcher.fetch_real_news", return_value=[]):
            resp = auth_client.post("/api/news/generate/")
        assert resp.status_code == 503
        assert resp.json()["detail"] == "No new articles from the news sources right now."
        assert not DiscoverCard.objects.exists()


@pytest.mark.django_db
def test_news_topic_counts_leave_out_expired_articles(auth_client):
    now = timezone.now()
    for topic, expires_at in [
        ("sports", now + timedelta(days=1)),
        ("sports", None),
        ("sports", now - timedelta(hours=1)),
        ("culture", now - timedelta(hours=1)),
    ]:
        DiscoverCard.objects.create(type="news", title="t", topic=topic, expires_at=expires_at)

    topics = auth_client.get("/api/news/").json()["results"]["topics"]

    assert topics == [{"topic": "sports", "count": 2}]


def test_trivia_templates_are_in_the_admin():
    from django.contrib import admin

    from apps.discover.models import TriviaTemplate

    assert admin.site.is_registered(TriviaTemplate)
