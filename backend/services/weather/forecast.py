"""Today's forecast, sun times and hourly codes through Open-Meteo. Only coordinates and a date leave the server."""

import logging
from datetime import date

import httpx
from django.core.cache import cache

logger = logging.getLogger(__name__)

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
TIMEOUT_SECONDS = 5
CACHE_SECONDS = 6 * 60 * 60


def _first(daily: dict, name: str):
    values = daily.get(name) or []
    return values[0] if values else None


def _hourly(hourly) -> list:
    try:
        times, codes = hourly["time"], hourly["weather_code"]
        return [(t, int(c)) for t, c in zip(times, codes, strict=False) if c is not None]
    except Exception:
        return []


def fetch_forecast(lat: float, lon: float, day: date) -> dict | None:
    """Return the forecast for the given local day, or None.

    Keys: code, high, low, sunrise and sunset (local ISO strings or None), daylight
    (seconds or None), utc_offset (seconds) and hourly (list of (local ISO, code), or []).
    The sun and hourly extras are optional: when absent they are None / [], never a failure.

    The zone is `timezone=auto`: Open-Meteo derives it from the coordinates, so
    nothing about the learner but the coordinates is sent. None covers every kind
    of failure (network, HTTP, bad JSON). Only successes are cached, for 6 hours; a
    cache error is logged and the forecast is fetched or returned anyway.
    """
    key = f"weather2:{lat:.2f}:{lon:.2f}:{day.isoformat()}"
    try:
        cached = cache.get(key)
    except Exception as exc:
        logger.warning("Forecast cache read failed: %s", type(exc).__name__)
        cached = None
    if cached is not None:
        return cached
    try:
        resp = httpx.get(
            FORECAST_URL,
            params={
                "latitude": lat,
                "longitude": lon,
                "daily": (
                    "weather_code,temperature_2m_max,temperature_2m_min,"
                    "sunrise,sunset,daylight_duration"
                ),
                "hourly": "weather_code",
                "timezone": "auto",
                "start_date": day.isoformat(),
                "end_date": day.isoformat(),
            },
            timeout=TIMEOUT_SECONDS,
        )
        resp.raise_for_status()
        data = resp.json() or {}
        daily = data["daily"]
        forecast = {
            "code": int(daily["weather_code"][0]),
            "high": float(daily["temperature_2m_max"][0]),
            "low": float(daily["temperature_2m_min"][0]),
            "sunrise": _first(daily, "sunrise"),
            "sunset": _first(daily, "sunset"),
            "daylight": _first(daily, "daylight_duration"),
            "utc_offset": int(data.get("utc_offset_seconds") or 0),
            "hourly": _hourly(data.get("hourly")),
        }
    except Exception as exc:
        logger.warning("Forecast failed: %s", type(exc).__name__)
        return None
    try:
        cache.set(key, forecast, CACHE_SECONDS)
    except Exception as exc:
        logger.warning("Forecast cache write failed: %s", type(exc).__name__)
    return forecast
