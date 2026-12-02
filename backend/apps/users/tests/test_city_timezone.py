from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model
from django.urls import reverse
from rest_framework.test import APIClient

User = get_user_model()
GEOCODE = "apps.users.serializers.geocode_city"


@pytest.fixture
def user(db):
    return User.objects.create_user(username="cityuser", email="city@example.com", password="x")


@pytest.fixture
def client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


def _patch(client, data):
    return client.patch(reverse("users:me"), data, format="json")


def test_default_timezone_is_paris(user):
    assert user.timezone == "Europe/Paris"
    assert user.city == ""
    assert user.city_lat is None and user.city_lon is None


def test_patch_city_geocodes_and_saves(client, user):
    with patch(GEOCODE, return_value=(45.76, 4.84, "Lyon")) as geo:
        resp = _patch(client, {"city": "lyon"})
    assert resp.status_code == 200
    geo.assert_called_once_with("lyon")
    user.refresh_from_db()
    assert (user.city, user.city_lat, user.city_lon) == ("Lyon", 45.76, 4.84)
    assert resp.data["city"] == "Lyon"
    assert resp.data["city_lat"] == 45.76


def test_unknown_city_is_400(client, user):
    with patch(GEOCODE, return_value=None):
        resp = _patch(client, {"city": "Zzzzqx"})
    assert resp.status_code == 400
    assert resp.data == {"city": ["City not found."]}
    user.refresh_from_db()
    assert user.city == ""


def test_empty_city_clears_coordinates(client, user):
    user.city, user.city_lat, user.city_lon = "Lyon", 45.76, 4.84
    user.save()
    with patch(GEOCODE) as geo:
        resp = _patch(client, {"city": ""})
    assert resp.status_code == 200
    geo.assert_not_called()
    user.refresh_from_db()
    assert (user.city, user.city_lat, user.city_lon) == ("", None, None)


def test_invalid_timezone_is_400(client, user):
    resp = _patch(client, {"timezone": "Mars/Olympus"})
    assert resp.status_code == 400
    assert "timezone" in resp.data
    assert _patch(client, {"timezone": "Pacific/Auckland"}).status_code == 200
    user.refresh_from_db()
    assert user.timezone == "Pacific/Auckland"


def test_city_coordinates_are_read_only(client, user):
    resp = _patch(client, {"city_lat": 1.0, "city_lon": 2.0})
    assert resp.status_code == 200
    user.refresh_from_db()
    assert user.city_lat is None
    assert user.city_lon is None


def test_unchanged_city_is_not_regeocoded(client, user):
    user.city, user.city_lat, user.city_lon = "Lyon", 45.76, 4.84
    user.save()
    with patch(GEOCODE, return_value=None) as geo:
        resp = _patch(client, {"city": "Lyon", "daily_goal_minutes": 30})
    assert resp.status_code == 200
    geo.assert_not_called()
    user.refresh_from_db()
    assert user.daily_goal_minutes == 30
    assert (user.city, user.city_lat, user.city_lon) == ("Lyon", 45.76, 4.84)


def test_patch_without_city_does_not_geocode(client, user):
    user.city, user.city_lat, user.city_lon = "Lyon", 45.76, 4.84
    user.save()
    with patch(GEOCODE) as geo:
        resp = _patch(client, {"timezone": "Europe/Berlin"})
    assert resp.status_code == 200
    geo.assert_not_called()
    user.refresh_from_db()
    assert user.timezone == "Europe/Berlin"
    assert (user.city, user.city_lat, user.city_lon) == ("Lyon", 45.76, 4.84)
