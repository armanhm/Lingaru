from datetime import date, datetime
from datetime import timezone as dt_tz
from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model
from django.urls import reverse
from rest_framework.test import APIClient

User = get_user_model()
FORECAST = "apps.core.sky.fetch_forecast"


def _forecast(daylight=32280.0, sunrise="2026-12-13T07:42", sunset="2026-12-13T16:40"):
    return {
        "code": 71,
        "high": -1.0,
        "low": -6.0,
        "sunrise": sunrise,
        "sunset": sunset,
        "daylight": daylight,
        "utc_offset": -18000,
        "hourly": [(f"2026-12-13T{h:02d}:00", 71) for h in range(24)],
    }


def _client(username, target_language="fr", **fields):
    user = User.objects.create_user(
        username=username,
        email=f"{username}@example.com",
        password="pw12345!x",
        target_language=target_language,
        target_level="B2",
        **fields,
    )
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def toronto(db):
    return _client(
        "skyto", city="Testville", city_lat=43.65, city_lon=-79.38, timezone="America/Toronto"
    )


def test_sky_no_city(db):
    client = _client("skynocity")
    with patch(FORECAST) as fc:
        assert client.get(reverse("core-sky")).json() == {"available": False}
    fc.assert_not_called()


def test_sky_with_city_returns_utc_instants(toronto):
    with patch(FORECAST, return_value=_forecast()):
        body = toronto.get(reverse("core-sky")).json()
    assert body["available"] is True
    assert body["sunrise"] == "2026-12-13T12:42:00Z"
    assert body["sunset"] == "2026-12-13T21:40:00Z"
    assert body["polar"] is None
    assert len(body["hourly"]) == 24
    assert body["hourly"][0] == {"at": "2026-12-13T05:00:00Z", "code": 71}
    assert body["hourly"][0]["at"].endswith("Z")


def test_sky_polar_night(toronto):
    with patch(FORECAST, return_value=_forecast(daylight=0.0, sunrise=None, sunset=None)):
        body = toronto.get(reverse("core-sky")).json()
    assert body["polar"] == "night" and body["sunrise"] is None and body["sunset"] is None


def test_sky_polar_day_nulls_sun_times(toronto):
    with patch(FORECAST, return_value=_forecast(daylight=86400.0)):
        body = toronto.get(reverse("core-sky")).json()
    assert body["polar"] == "day" and body["sunrise"] is None and body["sunset"] is None


def test_sky_missing_extras(toronto):
    fc = _forecast(daylight=None, sunrise=None, sunset=None)
    fc["hourly"] = []
    with patch(FORECAST, return_value=fc):
        body = toronto.get(reverse("core-sky")).json()
    assert body == {
        "available": True,
        "sunrise": None,
        "sunset": None,
        "polar": None,
        "hourly": [],
    }


def test_sky_forecast_failure(toronto):
    with patch(FORECAST, return_value=None):
        assert toronto.get(reverse("core-sky")).json() == {"available": False}


def test_sky_uses_the_learners_local_date(db):
    client = _client(
        "skyjp", city="Testville", city_lat=35.68, city_lon=139.69, timezone="Asia/Tokyo"
    )
    now = datetime(2026, 12, 13, 20, 0, tzinfo=dt_tz.utc)
    with (
        patch(FORECAST, return_value=_forecast()) as fc,
        patch("apps.core.sessions.builder.timezone.now", return_value=now),
    ):
        client.get(reverse("core-sky"))
    assert fc.call_args.args[2] == date(2026, 12, 14)


def test_sky_requires_login(db):
    assert APIClient().get(reverse("core-sky")).status_code == 401


def test_sky_for_an_english_learner(db):
    client = _client(
        "skyen",
        target_language="en",
        city="Testville",
        city_lat=51.5,
        city_lon=-0.12,
        timezone="Europe/London",
    )
    fc = _forecast(sunrise="2026-12-13T08:00", sunset="2026-12-13T15:52")
    fc["utc_offset"] = 0
    with patch(FORECAST, return_value=fc):
        body = client.get(reverse("core-sky")).json()
    assert body["available"] is True
    assert body["sunrise"] == "2026-12-13T08:00:00Z"
    assert body["sunset"] == "2026-12-13T15:52:00Z"
    assert len(body["hourly"]) == 24


@pytest.mark.parametrize(
    ("offset", "sunrise", "first_hour"),
    [
        # India (+05:30): local 07:00 is 01:30 UTC; local midnight is 18:30 the day before.
        (19800, "2026-12-13T01:30:00Z", "2026-12-12T18:30:00Z"),
        # Newfoundland (-03:30): local 07:00 is 10:30 UTC; local midnight is 03:30.
        (-12600, "2026-12-13T10:30:00Z", "2026-12-13T03:30:00Z"),
    ],
)
def test_sky_half_hour_offsets(toronto, offset, sunrise, first_hour):
    fc = _forecast(sunrise="2026-12-13T07:00", sunset="2026-12-13T17:00")
    fc["utc_offset"] = offset
    with patch(FORECAST, return_value=fc):
        body = toronto.get(reverse("core-sky")).json()
    assert body["sunrise"] == sunrise
    assert body["hourly"][0]["at"] == first_hour


@pytest.mark.parametrize(
    "broken",
    [
        {"sunrise": "not a time"},
        {"sunset": "2026-13-45T99:00"},
        {"sunrise": 1234},
        {"hourly": [("yesterday-ish", 71)]},
        {"hourly": [("2026-12-13T00:00", 71, "extra")]},
        {"hourly": None},
        {"utc_offset": "five"},
    ],
)
def test_sky_malformed_forecast_is_unavailable(toronto, broken):
    fc = _forecast()
    fc.update(broken)
    with patch(FORECAST, return_value=fc):
        res = toronto.get(reverse("core-sky"))
    assert res.status_code == 200
    assert res.json() == {"available": False}


def test_sky_forecast_without_hourly_is_unavailable(toronto):
    fc = _forecast()
    del fc["hourly"]
    with patch(FORECAST, return_value=fc):
        res = toronto.get(reverse("core-sky"))
    assert res.status_code == 200
    assert res.json() == {"available": False}
