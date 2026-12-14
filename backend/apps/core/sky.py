"""The learner's city sky: sun times and hourly weather as UTC instants."""

from datetime import datetime, timedelta, timezone

from services.weather.forecast import fetch_forecast

from .sessions.builder import local_now

FULL_DAY_SECONDS = 86340
POLAR_NIGHT_SECONDS = 60


def _utc(local_iso: str | None, offset: int) -> str | None:
    if not local_iso:
        return None
    instant = datetime.fromisoformat(local_iso) - timedelta(seconds=offset)
    return instant.replace(tzinfo=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sky_for(user, now: datetime | None = None) -> dict:
    """{"available": False} without a city or forecast, else sun times, polar flag and 24 hours.

    A forecast with a malformed time, offset or hourly list, or with no hourly
    list at all, is unavailable too: the page then draws its time-only sky.
    """
    if user.city_lat is None or user.city_lon is None:
        return {"available": False}
    day = local_now(user, now).date()
    forecast = fetch_forecast(user.city_lat, user.city_lon, day)
    if not forecast or forecast.get("hourly") is None:
        return {"available": False}
    try:
        return _sky_body(forecast)
    except (TypeError, ValueError):
        return {"available": False}


def _sky_body(forecast: dict) -> dict:
    offset = forecast.get("utc_offset") or 0
    daylight = forecast.get("daylight")
    polar = None
    if daylight is not None:
        if daylight >= FULL_DAY_SECONDS:
            polar = "day"
        elif daylight <= POLAR_NIGHT_SECONDS:
            polar = "night"
    return {
        "available": True,
        "sunrise": None if polar else _utc(forecast.get("sunrise"), offset),
        "sunset": None if polar else _utc(forecast.get("sunset"), offset),
        "polar": polar,
        "hourly": [{"at": _utc(at, offset), "code": code} for at, code in forecast["hourly"]],
    }
