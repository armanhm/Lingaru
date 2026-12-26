"""A badge is told at the moment it is earned: the header, the list, and marking it as shown."""

import pytest
from django.db import transaction
from django.test import RequestFactory
from django.utils import timezone

from apps.gamification.constants import DEFAULT_BADGES
from apps.gamification.models import Badge, UserBadge
from apps.gamification.services import award_xp, check_streak
from tests.factories import UserFactory

HEADER = "X-New-Badges"
NEW = "/api/gamification/badges/new/"
ANNOUNCED = "/api/gamification/badges/announced/"
SCORE = "/api/gamification/mini-game/score/"
ROUND = {"game": "word_scramble", "score": 5, "total": 5}


@pytest.fixture
def auth_client(api_client, user):
    api_client.force_authenticate(user=user)
    return api_client


@pytest.fixture
def other(db):
    return UserFactory()


def make_badge(name="Ten XP", value=10, criteria_type="total_xp"):
    return Badge.objects.create(
        name=name, description="", icon="zap", criteria_type=criteria_type, criteria_value=value
    )


def earned(user, name="Ten XP", **fields):
    return UserBadge.objects.create(user=user, badge=make_badge(name), **fields)


# transaction=True: the header waits for a real commit.
@pytest.mark.django_db(transaction=True)
class TestHeader:
    def test_the_request_that_earns_a_badge_says_so(self, auth_client):
        make_badge()
        assert auth_client.post(SCORE, ROUND, format="json")[HEADER] == "1"

    def test_a_streak_badge_says_so_too(self, auth_client):
        make_badge(value=1, criteria_type="streak_days")
        assert auth_client.post(SCORE, ROUND, format="json")[HEADER] == "1"

    def test_only_that_request(self, auth_client):
        make_badge()
        auth_client.post(SCORE, ROUND, format="json")
        assert HEADER not in auth_client.post(SCORE, ROUND, format="json")
        assert HEADER not in auth_client.get(NEW)

    def test_no_badge_no_header(self, auth_client):
        make_badge(value=1000)
        assert HEADER not in auth_client.post(SCORE, ROUND, format="json")

    def test_a_page_on_another_origin_may_read_it(self, auth_client, settings):
        settings.CORS_ALLOWED_ORIGINS = ["https://app.example.com"]
        make_badge()
        response = auth_client.post(
            SCORE, ROUND, format="json", headers={"origin": "https://app.example.com"}
        )
        assert response[HEADER] == "1"
        assert HEADER in response["Access-Control-Expose-Headers"]


@pytest.mark.django_db(transaction=True)
class TestMiddleware:
    """The parts no endpoint shows by itself: what the view does is written here."""

    def respond(self, user, view):
        from django.http import HttpResponse

        from apps.gamification.new_badges import NewBadgesMiddleware

        def get_response(request):
            view()
            return HttpResponse()

        request = RequestFactory().post("/")
        request.user = user
        return NewBadgesMiddleware(get_response)(request)

    def test_a_badge_rolled_back_is_not_told(self, user):
        make_badge()

        def view():
            with pytest.raises(RuntimeError), transaction.atomic():
                award_xp(user, "quiz_correct", 10)
                raise RuntimeError

        assert HEADER not in self.respond(user, view)
        assert not UserBadge.objects.exists()

    def test_a_badge_rolled_back_to_a_savepoint_is_not_told(self, user):
        make_badge()

        def view():
            with transaction.atomic():
                with pytest.raises(RuntimeError), transaction.atomic():
                    award_xp(user, "quiz_correct", 10)
                    raise RuntimeError

        assert HEADER not in self.respond(user, view)

    def test_a_badge_of_someone_else_is_not_told(self, user, other):
        make_badge()
        assert HEADER not in self.respond(user, lambda: award_xp(other, "quiz_correct", 10))
        assert UserBadge.objects.filter(user=other).exists()

    def test_nothing_is_carried_over_from_outside_a_request(self, user):
        make_badge()
        award_xp(user, "quiz_correct", 10)
        assert HEADER not in self.respond(user, lambda: None)


@pytest.mark.django_db
class TestNewBadges:
    def test_lists_only_own_badges_not_announced_oldest_first(self, auth_client, user, other):
        first = earned(user, "First")
        second = earned(user, "Second")
        earned(user, "Old", announced_at=timezone.now())
        earned(other, "Not mine")
        response = auth_client.get(NEW)
        assert response.status_code == 200
        badges = response.json()["badges"]
        assert [b["id"] for b in badges] == [first.pk, second.pk]
        assert badges[0]["name"] == "First"
        assert (badges[0]["criteria_type"], badges[0]["criteria_value"]) == ("total_xp", 10)

    def test_a_badge_earned_outside_a_request_is_listed(self, auth_client, user):
        make_badge()
        award_xp(user, "quiz_correct", 10)
        assert [b["name"] for b in auth_client.get(NEW).json()["badges"]] == ["Ten XP"]

    def test_one_query(self, auth_client, user, django_assert_num_queries):
        earned(user, "First")
        earned(user, "Second")
        with django_assert_num_queries(1):
            auth_client.get(NEW)

    def test_both_need_a_learner(self, api_client):
        assert api_client.get(NEW).status_code == 401
        assert api_client.post(ANNOUNCED, {"ids": [1]}, format="json").status_code == 401


@pytest.mark.django_db
class TestAnnounced:
    def test_marks_exactly_the_shown_ones(self, auth_client, user):
        shown, later = earned(user, "Shown"), earned(user, "Later")
        response = auth_client.post(ANNOUNCED, {"ids": [shown.pk]}, format="json")
        assert (response.status_code, response.json()) == (200, {"announced": 1})
        shown.refresh_from_db()
        assert shown.announced_at is not None
        assert [b["id"] for b in auth_client.get(NEW).json()["badges"]] == [later.pk]

    def test_again_changes_nothing(self, auth_client, user):
        badge = earned(user)
        auth_client.post(ANNOUNCED, {"ids": [badge.pk]}, format="json")
        badge.refresh_from_db()
        when = badge.announced_at
        response = auth_client.post(ANNOUNCED, {"ids": [badge.pk, badge.pk]}, format="json")
        assert (response.status_code, response.json()) == (200, {"announced": 0})
        badge.refresh_from_db()
        assert badge.announced_at == when

    def test_never_someone_elses(self, auth_client, other):
        theirs = earned(other)
        response = auth_client.post(ANNOUNCED, {"ids": [theirs.pk]}, format="json")
        assert response.json() == {"announced": 0}
        theirs.refresh_from_db()
        assert theirs.announced_at is None

    @pytest.mark.parametrize(
        "body",
        [
            {},
            {"ids": None},
            {"ids": []},
            {"ids": "x"},
            {"ids": 3},
            {"ids": ["x"]},
            {"ids": [None]},
            {"ids": [True]},
            {"ids": [[1]]},
            {"ids": [{"id": 1}]},
            {"ids": [1.5]},
            {"ids": [0]},
            {"ids": [-1]},
            {"ids": [2**63]},
            {"ids": list(range(1, 102))},
            [1],
            "x",
            None,
        ],
    )
    def test_bad_input_is_a_400(self, auth_client, body):
        assert auth_client.post(ANNOUNCED, body, format="json").status_code == 400


@pytest.mark.django_db
class TestAnswerPath:
    """What an award costs when it earns nothing, with every default badge still open."""

    @pytest.fixture(autouse=True)
    def badges(self, db):
        for badge in DEFAULT_BADGES:
            Badge.objects.create(**badge)

    def test_an_award(self, user, django_assert_num_queries):
        award_xp(user, "quiz_correct", 5)
        with django_assert_num_queries(16):
            award_xp(user, "quiz_correct", 5, source_id="quiz_session_1")

    def test_the_first_practice_of_a_day(self, user, django_assert_num_queries):
        award_xp(user, "quiz_correct", 5)
        with django_assert_num_queries(7):
            check_streak(user)

    def test_more_practice_on_that_day(self, user, django_assert_num_queries):
        check_streak(user)
        with django_assert_num_queries(3):
            check_streak(user)
