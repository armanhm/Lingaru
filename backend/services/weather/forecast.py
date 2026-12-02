"""Today's forecast through Open-Meteo. Only coordinates and a date leave the server."""

import logging
from datetime import date

import httpx
from django.core.cache import cache

logger = logging.getLogger(__name__)

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
TIMEOUT_SECONDS = 5
CACHE_SECONDS = 6 * 60 * 60


def fetch_forecast(lat: float, lon: float, tz: str, day: date) -> dict | None:
    """Return {"code", "high", "low"} for the given local day, or None.

    None covers every kind of failure (network, HTTP, bad JSON). Only successes
    are cached, for 6 hours.
    """
    key = f"weather:{lat:.2f}:{lon:.2f}:{day.isoformat()}"
    cached = cache.get(key)
    if cached is not None:
        return cached
    try:
        resp = httpx.get(
            FORECAST_URL,
            params={
                "latitude": lat,
                "longitude": lon,
                "daily": "weather_code,temperature_2m_max,temperature_2m_min",
                "timezone": tz,
                "start_date": day.isoformat(),
                "end_date": day.isoformat(),
            },
            timeout=TIMEOUT_SECONDS,
        )
        resp.raise_for_status()
        daily = (resp.json() or {})["daily"]
        forecast = {
            "code": int(daily["weather_code"][0]),
            "high": float(daily["temperature_2m_max"][0]),
            "low": float(daily["temperature_2m_min"][0]),
        }
    except Exception as exc:
        logger.warning("Forecast failed: %s", type(exc).__name__)
        return None
    cache.set(key, forecast, CACHE_SECONDS)
    return forecast
