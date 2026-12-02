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
    assert result == {"code": 61, "high": 9.4, "low": 3.6}
    params = get.call_args.kwargs["params"]
    assert params == {
        "latitude": 45.7578,
        "longitude": 4.832,
        "daily": "weather_code,temperature_2m_max,temperature_2m_min",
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
    assert cache.get("weather:45.76:4.83:2026-12-02") == first


def test_cache_read_error_still_fetches():
    with (
        patch("services.weather.forecast.cache.get", side_effect=ConnectionError("redis down")),
        patch("services.weather.forecast.httpx.get", return_value=_response(PAYLOAD)),
    ):
        assert fetch_forecast(45.0, 4.0, DAY) == {"code": 61, "high": 9.4, "low": 3.6}


def test_cache_write_error_still_returns_the_forecast():
    with (
        patch("services.weather.forecast.httpx.get", return_value=_response(PAYLOAD)),
        patch("services.weather.forecast.cache.set", side_effect=ConnectionError("redis down")),
    ):
        assert fetch_forecast(45.0, 4.0, DAY) == {"code": 61, "high": 9.4, "low": 3.6}
