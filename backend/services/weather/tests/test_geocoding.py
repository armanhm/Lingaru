from unittest.mock import MagicMock, patch

import httpx

from services.weather.geocoding import geocode_city


def _response(payload):
    resp = MagicMock()
    resp.json.return_value = payload
    resp.raise_for_status.return_value = None
    return resp


def test_geocode_parses_first_result():
    payload = {"results": [{"name": "Lyon", "latitude": 45.74846, "longitude": 4.84671}]}
    with patch("services.weather.geocoding.httpx.get", return_value=_response(payload)) as get:
        assert geocode_city("Lyon") == (45.74846, 4.84671, "Lyon")
    args, kwargs = get.call_args
    assert args[0] == "https://geocoding-api.open-meteo.com/v1/search"
    assert kwargs["params"] == {"name": "Lyon", "count": 1, "language": "fr"}
    assert kwargs["timeout"] == 5


def test_geocode_returns_none_on_error_or_empty():
    with patch("services.weather.geocoding.httpx.get", return_value=_response({})):
        assert geocode_city("Nowhereville") is None
    with patch("services.weather.geocoding.httpx.get", return_value=_response({"results": []})):
        assert geocode_city("Nowhereville") is None
    with patch("services.weather.geocoding.httpx.get", side_effect=httpx.ConnectError("down")):
        assert geocode_city("Lyon") is None
    bad = _response(None)
    bad.json.side_effect = ValueError("not json")
    with patch("services.weather.geocoding.httpx.get", return_value=bad):
        assert geocode_city("Lyon") is None
