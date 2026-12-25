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


@pytest.mark.parametrize("choice", [0, 5, 10, 20])
def test_the_number_of_new_words_a_day_is_saved_with_the_others(client, user, choice):
    user.preferences = {"menu_position": "left"}
    user.save(update_fields=["preferences"])

    assert _patch(client, {"srs_new_per_day": choice}).status_code == 200
    user.refresh_from_db()
    assert user.preferences == {"menu_position": "left", "srs_new_per_day": choice}

    assert _patch(client, {"srs_new_per_day": None}).status_code == 200
    user.refresh_from_db()
    assert user.preferences == {"menu_position": "left"}


@pytest.mark.parametrize("bad", [1, -5, 60, "5", 5.0, False, True, [5], {}])
def test_another_number_of_new_words_is_refused(client, user, bad):
    user.preferences = {"srs_new_per_day": 10}
    user.save(update_fields=["preferences"])

    assert _patch(client, {"srs_new_per_day": bad}).status_code == 400
    user.refresh_from_db()
    assert user.preferences == {"srs_new_per_day": 10}
