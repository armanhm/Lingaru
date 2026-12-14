from datetime import date
from unittest.mock import MagicMock, patch

import httpx
import pytest
from django.core.cache import cache

from services.weather.forecast import fetch_forecast

PAYLOAD = {
    "daily": {
        "weather_code": [61],
        "temperature_2m_max": [9.4],
        "temperature_2m_min": [3.6],
    }
}
DAY = date(2026, 12, 2)


@pytest.fixture(autouse=True)
def _clear_cache():
    cache.clear()
    yield
    cache.clear()


def _response(payload):
    resp = MagicMock()
    resp.json.return_value = payload
    resp.raise_for_status.return_value = None
    return resp


def test_fetch_forecast_parses_daily():
    with patch("services.weather.forecast.httpx.get", return_value=_response(PAYLOAD)) as get:
        result = fetch_forecast(45.7578, 4.832, DAY)
    assert (result["code"], result["high"], result["low"]) == (61, 9.4, 3.6)
    params = get.call_args.kwargs["params"]
    assert params == {
        "latitude": 45.7578,
        "longitude": 4.832,
        "daily": "weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,daylight_duration",
        "hourly": "weather_code",
        "timezone": "auto",
        "start_date": "2026-12-02",
        "end_date": "2026-12-02",
    }
    assert get.call_args.kwargs["timeout"] == 5


def test_fetch_forecast_none_on_timeout():
    with patch("services.weather.forecast.httpx.get", side_effect=httpx.TimeoutException("slow")):
        assert fetch_forecast(45.0, 4.0, DAY) is None


def test_fetch_forecast_none_on_bad_payload():
    with patch("services.weather.forecast.httpx.get", return_value=_response({"daily": {}})):
        assert fetch_forecast(45.0, 4.0, DAY) is None


def test_failure_is_not_cached():
    with patch("services.weather.forecast.httpx.get", side_effect=httpx.TimeoutException("slow")):
        fetch_forecast(45.0, 4.0, DAY)
    with patch("services.weather.forecast.httpx.get", return_value=_response(PAYLOAD)):
        assert fetch_forecast(45.0, 4.0, DAY) is not None


def test_fetch_forecast_uses_cache():
    with patch("services.weather.forecast.httpx.get", return_value=_response(PAYLOAD)) as get:
        first = fetch_forecast(45.7578, 4.832, DAY)
        second = fetch_forecast(45.7578, 4.832, DAY)
    assert first == second
    assert get.call_count == 1
    assert cache.get("weather2:45.76:4.83:2026-12-02") == first


def test_cache_read_error_still_fetches():
    with (
        patch("services.weather.forecast.cache.get", side_effect=ConnectionError("redis down")),
        patch("services.weather.forecast.httpx.get", return_value=_response(PAYLOAD)),
    ):
        assert fetch_forecast(45.0, 4.0, DAY)["code"] == 61


def test_cache_write_error_still_returns_the_forecast():
    with (
        patch("services.weather.forecast.httpx.get", return_value=_response(PAYLOAD)),
        patch("services.weather.forecast.cache.set", side_effect=ConnectionError("redis down")),
    ):
        assert fetch_forecast(45.0, 4.0, DAY)["code"] == 61


FULL = {
    "utc_offset_seconds": -18000,
    "daily": {
        "weather_code": [71],
        "temperature_2m_max": [-1.0],
        "temperature_2m_min": [-6.0],
        "sunrise": ["2026-12-13T07:42"],
        "sunset": ["2026-12-13T16:40"],
        "daylight_duration": [32280.0],
    },
    "hourly": {
        "time": [f"2026-12-13T{h:02d}:00" for h in range(24)],
        "weather_code": [71] * 24,
    },
}


def test_forecast_adds_sun_and_hourly():
    with patch("services.weather.forecast.httpx.get", return_value=_response(FULL)):
        f = fetch_forecast(43.65, -79.38, date(2026, 12, 13))
    assert f["code"] == 71 and f["sunrise"] == "2026-12-13T07:42"
    assert f["sunset"] == "2026-12-13T16:40" and f["daylight"] == 32280.0
    assert f["utc_offset"] == -18000
    assert len(f["hourly"]) == 24 and f["hourly"][0] == ("2026-12-13T00:00", 71)


def test_forecast_without_extras_keeps_the_basics():
    with patch("services.weather.forecast.httpx.get", return_value=_response(PAYLOAD)):
        f = fetch_forecast(43.65, -79.38, DAY)
    assert f["high"] == 9.4 and f["sunrise"] is None and f["sunset"] is None
    assert f["daylight"] is None and f["hourly"] == [] and f["utc_offset"] == 0


def test_forecast_params_send_only_coordinates_and_date():
    with patch("services.weather.forecast.httpx.get", return_value=_response(PAYLOAD)) as get:
        fetch_forecast(43.65, -79.38, DAY)
    assert set(get.call_args.kwargs["params"]) == {
        "latitude",
        "longitude",
        "daily",
        "hourly",
        "timezone",
        "start_date",
        "end_date",
    }
