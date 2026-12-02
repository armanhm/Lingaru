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
        result = fetch_forecast(45.7578, 4.832, "Europe/Paris", DAY)
    assert result == {"code": 61, "high": 9.4, "low": 3.6}
    params = get.call_args.kwargs["params"]
    assert params["latitude"] == 45.7578
    assert params["timezone"] == "Europe/Paris"
    assert params["start_date"] == params["end_date"] == "2026-12-02"
    assert params["daily"] == "weather_code,temperature_2m_max,temperature_2m_min"
    assert get.call_args.kwargs["timeout"] == 5


def test_fetch_forecast_none_on_timeout():
    with patch("services.weather.forecast.httpx.get", side_effect=httpx.TimeoutException("slow")):
        assert fetch_forecast(45.0, 4.0, "Europe/Paris", DAY) is None


def test_fetch_forecast_none_on_bad_payload():
    with patch("services.weather.forecast.httpx.get", return_value=_response({"daily": {}})):
        assert fetch_forecast(45.0, 4.0, "Europe/Paris", DAY) is None


def test_failure_is_not_cached():
    with patch("services.weather.forecast.httpx.get", side_effect=httpx.TimeoutException("slow")):
        fetch_forecast(45.0, 4.0, "Europe/Paris", DAY)
    with patch("services.weather.forecast.httpx.get", return_value=_response(PAYLOAD)):
        assert fetch_forecast(45.0, 4.0, "Europe/Paris", DAY) is not None


def test_fetch_forecast_uses_cache():
    with patch("services.weather.forecast.httpx.get", return_value=_response(PAYLOAD)) as get:
        first = fetch_forecast(45.7578, 4.832, "Europe/Paris", DAY)
        second = fetch_forecast(45.7578, 4.832, "Europe/Paris", DAY)
    assert first == second
    assert get.call_count == 1
    assert cache.get("weather:45.76:4.83:2026-12-02") == first
