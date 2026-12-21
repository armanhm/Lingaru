import pytest
from django.urls import reverse
from rest_framework.test import APIClient


@pytest.fixture
def client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


def _patch(client, data):
    return client.patch(reverse("users:me"), data, format="json")


@pytest.mark.parametrize("position", ["bottom", "top", "left"])
def test_menu_position_round_trips_with_the_other_preferences(client, user, position):
    prefs = {"flashcard_count": 25, "menu_position": position}
    resp = _patch(client, {"preferences": prefs})
    assert resp.status_code == 200
    assert resp.data["preferences"] == prefs
    user.refresh_from_db()
    assert user.preferences == prefs
    assert client.get(reverse("users:me")).data["preferences"]["menu_position"] == position


@pytest.mark.parametrize("bad", ["right", "", "TOP", None, 3, ["top"]])
def test_an_unknown_menu_position_is_refused(client, user, bad):
    user.preferences = {"flashcard_count": 25}
    user.save(update_fields=["preferences"])
    resp = _patch(client, {"preferences": {"flashcard_count": 30, "menu_position": bad}})
    assert resp.status_code == 400
    assert "preferences" in resp.data
    user.refresh_from_db()
    assert user.preferences == {"flashcard_count": 25}


def test_preferences_without_a_menu_position_still_save(client, user):
    resp = _patch(client, {"preferences": {"speed_round_timer": 45}})
    assert resp.status_code == 200
    assert "menu_position" not in resp.data["preferences"]
