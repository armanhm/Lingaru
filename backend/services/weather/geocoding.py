"""City geocoding through Open-Meteo. Only the city name leaves the server."""

import logging

import httpx

logger = logging.getLogger(__name__)

GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search"
TIMEOUT_SECONDS = 5


def geocode_city(name: str) -> tuple[float, float, str] | None:
    """Return (lat, lon, display name) for the best match, or None.

    None covers no result and every kind of failure (network, HTTP, bad JSON).
    """
    try:
        resp = httpx.get(
            GEOCODING_URL,
            params={"name": name, "count": 1, "language": "fr"},
            timeout=TIMEOUT_SECONDS,
        )
        resp.raise_for_status()
        results = (resp.json() or {}).get("results") or []
        if not results:
            return None
        first = results[0]
        return float(first["latitude"]), float(first["longitude"]), str(first["name"])
    except Exception as exc:
        logger.warning("Geocoding failed: %s", type(exc).__name__)
        return None
