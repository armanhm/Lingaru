import pytest
from django.urls import reverse
from rest_framework.test import APIClient


@pytest.fixture
def client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


def _patch(client, preferences):
    return client.patch(reverse("users:me"), {"preferences": preferences}, format="json")


CHOICES = [("srs_new_per_day", n) for n in (0, 5, 10, 20)] + [
    ("srs_target", n) for n in (85, 90, 95)
]
WRONG = [("srs_new_per_day", bad) for bad in (1, -5, 60, "5", 5.0, False, True, [5], {})] + [
    ("srs_target", bad) for bad in (0, 80, 100, 0.9, "90", 90.0, True, [90])
]


@pytest.mark.parametrize(("key", "choice"), CHOICES)
def test_a_flashcard_choice_is_saved_with_the_other_preferences(client, user, key, choice):
    user.preferences = {"menu_position": "left"}
    user.save(update_fields=["preferences"])

    assert _patch(client, {key: choice}).status_code == 200
    user.refresh_from_db()
    assert user.preferences == {"menu_position": "left", key: choice}

    assert _patch(client, {key: None}).status_code == 200
    user.refresh_from_db()
    assert user.preferences == {"menu_position": "left"}


@pytest.mark.parametrize(("key", "bad"), WRONG)
def test_another_flashcard_choice_is_refused(client, user, key, bad):
    user.preferences = {"srs_new_per_day": 10, "srs_target": 95}
    user.save(update_fields=["preferences"])

    assert _patch(client, {key: bad}).status_code == 400
    user.refresh_from_db()
    assert user.preferences == {"srs_new_per_day": 10, "srs_target": 95}
