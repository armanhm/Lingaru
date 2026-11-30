from datetime import date

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.gamification.models import Badge, UserBadge, UserStats, XPTransaction

User = get_user_model()


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def user(db):
    return User.objects.create_user(
        username="testuser",
        email="test@example.com",
        password="testpass123",
    )


@pytest.fixture
def auth_client(api_client, user):
    api_client.force_authenticate(user=user)
    return api_client


@pytest.mark.django_db
class TestStatsEndpoint:
    def test_unauthenticated_returns_401(self, api_client):
        resp = api_client.get("/api/gamification/stats/")
        assert resp.status_code == 401

    def test_returns_stats_for_new_user(self, auth_client, user):
        resp = auth_client.get("/api/gamification/stats/")
        assert resp.status_code == 200
        data = resp.json()
        assert data["total_xp"] == 0
        assert data["level"] == 0
        assert data["level_name"] == "Debutant"
        assert data["current_streak"] == 0
        assert data["longest_streak"] == 0

    def test_returns_existing_stats(self, auth_client, user):
        UserStats.objects.create(
            user=user,
            total_xp=500,
            level=2,
            current_streak=5,
            longest_streak=10,
            last_active_date=date(2026, 4, 4),
        )
        resp = auth_client.get("/api/gamification/stats/")
        data = resp.json()
        assert data["total_xp"] == 500
        assert data["level_name"] == "Apprenti"
        assert data["current_streak"] == 5

    def test_includes_rank(self, auth_client, user):
        UserStats.objects.create(user=user, total_xp=100)
        resp = auth_client.get("/api/gamification/stats/")
        data = resp.json()
        assert "rank" in data
        assert data["rank"] == 1


@pytest.mark.django_db
class TestStatsNextLevel:
    def test_stats_include_next_level(self, auth_client, user):
        UserStats.objects.create(user=user, total_xp=120, level=1)
        data = auth_client.get("/api/gamification/stats/").json()
        assert data["next_level"] == 2
        assert data["xp_to_next_level"] == 380

    def test_next_level_is_null_at_top_level(self, auth_client, user):
        UserStats.objects.create(user=user, total_xp=10000, level=5)
        data = auth_client.get("/api/gamification/stats/").json()
        assert data["next_level"] is None
        assert data["xp_to_next_level"] is None


@pytest.mark.django_db
class TestBadgeProgress:
    def _available(self, client):
        return client.get("/api/gamification/badges/").json()["available"]

    def test_available_badges_carry_current_value(self, auth_client, user):
        from django.core.management import call_command

        call_command("seed_badges")
        UserStats.objects.create(user=user, current_streak=4)
        week = next(
            b
            for b in self._available(auth_client)
            if b["criteria_type"] == "streak_days" and b["criteria_value"] == 7
        )
        assert week["current_value"] == 4

    def test_current_value_is_capped_at_criteria_value(self, auth_client, user):
        Badge.objects.create(
            name="Streak 3",
            description="d",
            icon="flame",
            criteria_type="streak_days",
            criteria_value=3,
        )
        UserStats.objects.create(user=user, current_streak=9)
        # Not yet awarded (no award_xp call), so it is still available.
        assert self._available(auth_client)[0]["current_value"] == 3

    def test_unknown_criteria_type_gives_zero(self, auth_client, user):
        Badge.objects.create(
            name="Odd", description="d", icon="star", criteria_type="mystery", criteria_value=5
        )
        assert self._available(auth_client)[0]["current_value"] == 0

    def test_earned_badges_have_no_current_value(self, auth_client, user):
        b = Badge.objects.create(
            name="Done", description="d", icon="star", criteria_type="total_xp", criteria_value=0
        )
        UserBadge.objects.create(user=user, badge=b)
        earned = auth_client.get("/api/gamification/badges/").json()["earned"]
        assert "current_value" not in earned[0]

    def test_earned_badges_carry_their_rule(self, auth_client, user):
        # The page names a mark by its rule, not by its English name.
        b = Badge.objects.create(
            name="Done",
            description="d",
            icon="star",
            criteria_type="streak_days",
            criteria_value=7,
        )
        UserBadge.objects.create(user=user, badge=b)
        earned = auth_client.get("/api/gamification/badges/").json()["earned"][0]
        assert earned["criteria_type"] == "streak_days"
        assert earned["criteria_value"] == 7

    def test_query_count_does_not_grow_with_badges(
        self, auth_client, user, django_assert_num_queries
    ):
        from django.core.management import call_command

        call_command("seed_badges")
        UserStats.objects.create(user=user)
        # Auth is forced, so: stats get_or_create (1), earned ids (1), earned rows (1),
        # available badges (1), then one query each for the three database-backed
        # criteria types (quizzes, perfect quizzes, conversations).
        with django_assert_num_queries(7):
            auth_client.get("/api/gamification/badges/")
        for i in range(5):
            Badge.objects.create(
                name=f"Extra {i}",
                description="d",
                icon="star",
                criteria_type="quizzes_completed",
                criteria_value=100 + i,
            )
        with django_assert_num_queries(7):
            auth_client.get("/api/gamification/badges/")


@pytest.mark.django_db
class TestBadgesEndpoint:
    def test_returns_earned_and_available(self, auth_client, user):
        b1 = Badge.objects.create(
            name="Earned Badge",
            description="d",
            icon="star",
            criteria_type="total_xp",
            criteria_value=0,
        )
        b2 = Badge.objects.create(
            name="Locked Badge",
            description="d",
            icon="lock",
            criteria_type="total_xp",
            criteria_value=9999,
        )
        UserBadge.objects.create(user=user, badge=b1)

        resp = auth_client.get("/api/gamification/badges/")
        assert resp.status_code == 200
        data = resp.json()
        assert len(data["earned"]) == 1
        assert data["earned"][0]["name"] == "Earned Badge"
        assert len(data["available"]) == 1
        assert data["available"][0]["name"] == "Locked Badge"


@pytest.mark.django_db
class TestLeaderboardEndpoint:
    def test_returns_top_users(self, auth_client):
        for i in range(5):
            u = User.objects.create_user(
                username=f"leader{i}",
                email=f"leader{i}@example.com",
                password="testpass123",
            )
            UserStats.objects.create(user=u, total_xp=(5 - i) * 100)

        resp = auth_client.get("/api/gamification/leaderboard/")
        assert resp.status_code == 200
        data = resp.json()
        assert len(data["results"]) == 5
        # First user has highest XP
        assert data["results"][0]["total_xp"] == 500

    def test_ties_keep_a_stable_order_by_user_id(self, auth_client):
        # Created in reverse id order of their usernames, so a name or
        # insertion-order sort would differ from the user id order.
        users = []
        for name in ("zoe", "adam", "mila"):
            u = User.objects.create_user(
                username=name, email=f"{name}@example.com", password="testpass123"
            )
            UserStats.objects.create(user=u, total_xp=300)
            users.append(u)
        results = auth_client.get("/api/gamification/leaderboard/").json()["results"]
        tied = [r["username"] for r in results if r["total_xp"] == 300]
        expected = [u.username for u in sorted(users, key=lambda u: u.id)]
        assert tied == expected

    def test_leaderboard_query_breaks_ties_by_user_id(self, auth_client, user):
        # SQLite often returns ties in id order anyway; the query itself must
        # say so, or another database may not.
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        UserStats.objects.create(user=user, total_xp=10)
        with CaptureQueriesContext(connection) as ctx:
            auth_client.get("/api/gamification/leaderboard/")
        board = [q["sql"] for q in ctx.captured_queries if "ORDER BY" in q["sql"]]
        assert board
        order = board[-1].split("ORDER BY", 1)[1]
        assert "total_xp" in order and "user_id" in order
        assert order.index("total_xp") < order.index("user_id")

    def test_leaderboard_limited_to_top_50(self, auth_client):
        resp = auth_client.get("/api/gamification/leaderboard/")
        assert resp.status_code == 200


@pytest.mark.django_db
class TestHistoryEndpoint:
    def test_returns_recent_transactions(self, auth_client, user):
        for i in range(3):
            XPTransaction.objects.create(
                user=user,
                activity_type="quiz_correct",
                xp_amount=5,
            )
        resp = auth_client.get("/api/gamification/history/")
        assert resp.status_code == 200
        data = resp.json()
        assert len(data["results"]) == 3


# Every game id the frontend passes to submitMiniGameScore (frontend/src/pages/*).
FRONTEND_GAME_IDS = [
    "word_scramble",
    "match_pairs",
    "gender_snap",
    "speed_round",
    "missing_letter",
    "listening_challenge",
]


@pytest.mark.django_db
class TestMiniGameScore:
    @pytest.mark.parametrize("game", FRONTEND_GAME_IDS)
    def test_frontend_game_awards_xp(self, auth_client, user, game):
        resp = auth_client.post(
            "/api/gamification/mini-game/score/",
            {"game": game, "score": 5, "total": 10},
            format="json",
        )
        assert resp.status_code == 200
        assert resp.data["xp_earned"] == 10
        assert XPTransaction.objects.filter(user=user, activity_type=f"mini_game_{game}").exists()

    def test_unknown_game_rejected(self, auth_client):
        resp = auth_client.post(
            "/api/gamification/mini-game/score/",
            {"game": "nope", "score": 5, "total": 10},
            format="json",
        )
        assert resp.status_code == 400
