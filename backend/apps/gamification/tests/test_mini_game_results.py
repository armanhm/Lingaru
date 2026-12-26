"""The learner's last result of each mini-game, for the games hub's cards."""

from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.gamification.models import MiniGameResult
from tests.factories import UserFactory

SCORE_URL = "/api/gamification/mini-game/score/"
RESULTS_URL = "/api/gamification/mini-game/results/"


def _client(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _post(client, game, score, total):
    return client.post(SCORE_URL, {"game": game, "score": score, "total": total}, format="json")


@pytest.mark.django_db
class TestSavingTheLastResult:
    def test_a_round_saves_its_score_and_total(self):
        user = UserFactory()
        resp = _post(_client(user), "word_scramble", 7, 10)
        assert resp.status_code == 200
        result = MiniGameResult.objects.get(user=user, game="word_scramble")
        assert (result.score, result.total, result.language) == (7, 10, "fr")

    def test_a_later_round_replaces_the_earlier_one(self):
        user = UserFactory()
        client = _client(user)
        _post(client, "match_pairs", 3, 12)
        _post(client, "match_pairs", 9, 12)
        assert MiniGameResult.objects.filter(user=user, game="match_pairs").count() == 1
        assert MiniGameResult.objects.get(user=user, game="match_pairs").score == 9

    def test_a_round_with_no_right_answer_is_still_saved_and_earns_nothing(self):
        user = UserFactory()
        resp = _post(_client(user), "speed_round", 0, 10)
        assert resp.data["xp_earned"] == 0
        assert MiniGameResult.objects.get(user=user, game="speed_round").score == 0

    def test_an_unknown_game_saves_nothing(self):
        user = UserFactory()
        resp = _post(_client(user), "nope", 3, 10)
        assert resp.status_code == 400
        assert not MiniGameResult.objects.exists()

    @pytest.mark.parametrize(
        "score,total",
        [
            (-1, 10),
            (3, 0),
            ("x", 10),
            (3, None),
            (True, 10),
            (7.5, 10),
            (7, 10.5),
            ("7.5", 10),
            (3, 1001),
            (1001, 1000),
        ],
    )
    def test_a_score_that_cannot_be_right_is_rejected(self, score, total):
        user = UserFactory()
        resp = _client(user).post(
            SCORE_URL, {"game": "word_scramble", "score": score, "total": total}, format="json"
        )
        assert resp.status_code == 400
        assert not MiniGameResult.objects.exists()

    def test_a_score_over_the_total_is_kept_at_the_total(self):
        # Match pairs adds a bonus for few moves, so a small board can score
        # past its total: the XP stays as before, the result reads "all".
        user = UserFactory()
        resp = _post(_client(user), "match_pairs", 7, 6)
        assert resp.data["xp_earned"] == 14
        assert MiniGameResult.objects.get(user=user, game="match_pairs").score == 6

    def test_whole_number_floats_and_the_bounds_are_accepted(self):
        user = UserFactory()
        assert _post(_client(user), "word_scramble", 7.0, 1000).status_code == 200
        assert MiniGameResult.objects.get(user=user, game="word_scramble").total == 1000

    def test_match_pairs_keeps_its_moves(self):
        user = UserFactory()
        resp = _client(user).post(
            SCORE_URL,
            {"game": "match_pairs", "score": 8, "total": 12, "moves": 14},
            format="json",
        )
        assert resp.status_code == 200
        assert resp.data["xp_earned"] == 16
        assert MiniGameResult.objects.get(user=user, game="match_pairs").moves == 14

    def test_a_round_without_moves_keeps_none(self):
        user = UserFactory()
        client = _client(user)
        client.post(
            SCORE_URL,
            {"game": "match_pairs", "score": 8, "total": 12, "moves": 14},
            format="json",
        )
        _post(client, "match_pairs", 9, 12)
        assert MiniGameResult.objects.get(user=user, game="match_pairs").moves is None

    @pytest.mark.parametrize("moves", [0, -2, 7.5, "x", True, 1001])
    def test_moves_that_cannot_be_right_are_rejected(self, moves):
        user = UserFactory()
        resp = _client(user).post(
            SCORE_URL,
            {"game": "match_pairs", "score": 8, "total": 12, "moves": moves},
            format="json",
        )
        assert resp.status_code == 400
        assert not MiniGameResult.objects.exists()

    def test_the_result_and_the_xp_are_saved_together(self, monkeypatch):
        # A failure while awarding the XP leaves no last result behind.
        from apps.gamification import views

        def broken(*args, **kwargs):
            raise RuntimeError("down")

        monkeypatch.setattr(views, "record_activity", broken)
        user = UserFactory()
        client = _client(user)
        client.raise_request_exception = False
        resp = _post(client, "word_scramble", 7, 10)
        assert resp.status_code == 500
        assert not MiniGameResult.objects.exists()

    def test_the_result_is_kept_per_target_language(self):
        user = UserFactory(target_language="en")
        _post(_client(user), "word_scramble", 4, 10)
        assert MiniGameResult.objects.get(user=user, game="word_scramble").language == "en"


@pytest.mark.django_db
class TestReadingTheLastResults:
    def test_needs_a_signed_in_learner(self):
        assert APIClient().get(RESULTS_URL).status_code == 401

    def test_a_new_learner_has_none(self):
        resp = _client(UserFactory()).get(RESULTS_URL)
        assert resp.status_code == 200
        assert resp.json() == {"results": {}}

    def test_each_game_gives_its_last_score_total_and_time(self):
        user = UserFactory()
        client = _client(user)
        _post(client, "word_scramble", 7, 10)
        _post(client, "gender_snap", 12, 15)
        data = client.get(RESULTS_URL).json()["results"]
        assert set(data) == {"word_scramble", "gender_snap"}
        assert data["word_scramble"]["score"] == 7
        assert data["word_scramble"]["total"] == 10
        assert data["word_scramble"]["played_at"]
        assert data["word_scramble"]["moves"] is None

    def test_match_pairs_gives_its_moves(self):
        user = UserFactory()
        client = _client(user)
        client.post(
            SCORE_URL,
            {"game": "match_pairs", "score": 8, "total": 12, "moves": 14},
            format="json",
        )
        assert client.get(RESULTS_URL).json()["results"]["match_pairs"]["moves"] == 14

    def test_only_the_learners_own_results(self):
        mine, theirs = UserFactory(), UserFactory()
        _post(_client(theirs), "word_scramble", 9, 10)
        _post(_client(mine), "match_pairs", 2, 12)
        data = _client(mine).get(RESULTS_URL).json()["results"]
        assert set(data) == {"match_pairs"}

    def test_only_the_current_target_language(self):
        user = UserFactory(target_language="fr")
        MiniGameResult.objects.create(
            user=user, game="word_scramble", language="en", score=1, total=10
        )
        MiniGameResult.objects.create(
            user=user, game="match_pairs", language="fr", score=5, total=12
        )
        data = _client(user).get(RESULTS_URL).json()["results"]
        assert set(data) == {"match_pairs"}

    def test_a_game_no_longer_offered_is_left_out(self):
        user = UserFactory()
        MiniGameResult.objects.create(
            user=user, game="retired_game", language="fr", score=1, total=2
        )
        assert _client(user).get(RESULTS_URL).json()["results"] == {}

    def test_one_query_whatever_the_number_of_games(self, django_assert_num_queries):
        user = UserFactory()
        client = _client(user)
        earlier = timezone.now() - timedelta(days=1)
        for game in (
            "word_scramble",
            "match_pairs",
            "gender_snap",
            "speed_round",
            "missing_letter",
        ):
            MiniGameResult.objects.create(
                user=user, game=game, language="fr", score=3, total=10, played_at=earlier
            )
        with django_assert_num_queries(1):
            resp = client.get(RESULTS_URL)
        assert len(resp.json()["results"]) == 5
