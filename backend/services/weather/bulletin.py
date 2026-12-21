"""A templated French weather bulletin with three useful words per condition."""

import math

_CODE_GROUPS: dict[str, set[int]] = {
    "clear": {0, 1},
    "cloudy": {2, 3},
    "fog": {45, 48},
    "drizzle": set(range(51, 58)),
    "rain": set(range(61, 68)) | {80, 81, 82},
    "snow": set(range(71, 78)) | {85, 86},
    "storm": set(range(95, 100)),
}

# condition -> (French clause, English clause)
_SENTENCES = {
    "clear": ("il fait beau", "the weather is fine"),
    "cloudy": ("le ciel est nuageux", "the sky is cloudy"),
    "fog": ("il y a du brouillard", "it is foggy"),
    "drizzle": ("il bruine", "it is drizzling"),
    "rain": ("il pleut", "it is raining"),
    "snow": ("il neige", "it is snowing"),
    "storm": ("il y a de l'orage", "there is a thunderstorm"),
}

_WORDS = {
    "clear": [
        ("le soleil", "the sun"),
        ("le ciel", "the sky"),
        ("il fait beau", "the weather is fine"),
    ],
    "cloudy": [
        ("un nuage", "a cloud"),
        ("nuageux", "cloudy"),
        ("le ciel", "the sky"),
    ],
    "fog": [
        ("le brouillard", "fog"),
        ("la visibilité", "visibility"),
        ("humide", "damp"),
    ],
    "drizzle": [
        ("la bruine", "drizzle"),
        ("une goutte", "a drop"),
        ("humide", "damp"),
    ],
    "rain": [
        ("la pluie", "rain"),
        ("un parapluie", "an umbrella"),
        ("il pleut", "it is raining"),
    ],
    "snow": [
        ("la neige", "snow"),
        ("le froid", "the cold"),
        ("il neige", "it is snowing"),
    ],
    "storm": [
        ("l'orage", "the thunderstorm"),
        ("le tonnerre", "thunder"),
        ("un éclair", "a flash of lightning"),
    ],
}


def condition_for_code(code: int) -> str:
    """Map a WMO weather code to one of the seven condition groups."""
    for condition, codes in _CODE_GROUPS.items():
        if code in codes:
            return condition
    return "cloudy"


def round_degrees(value: float) -> int:
    """Half up (2.5 gives 3, -2.5 gives -2), never "-0"; the bulletin and the step log agree."""
    rounded = math.floor(value + 0.5)
    return rounded or 0


def french_in_city(city: str) -> str:
    """ "À Lyon", but "Au Havre" and "Aux Sables-d'Olonne": a leading Le or Les contracts."""
    if city.startswith("Le "):
        return f"Au {city[3:]}"
    if city.startswith("Les "):
        return f"Aux {city[4:]}"
    return f"À {city}"


def weather_bulletin(forecast: dict, city: str) -> dict:
    """Build the bulletin for a forecast {"code", "high", "low"} in the given city."""
    condition = condition_for_code(forecast["code"])
    fr_clause, en_clause = _SENTENCES[condition]
    low, high = round_degrees(forecast["low"]), round_degrees(forecast["high"])

    if low == high:
        fr_temp = f"Il fera {low}"
        en_temp = f"The temperature will be {low}"
    else:
        fr_temp = f"Il fera entre {low} et {high}"
        en_temp = f"The temperature will be between {low} and {high}"
    plural = abs(low) >= 2 or abs(high) >= 2
    fr_unit = "degrés" if plural else "degré"
    en_unit = "degrees" if plural else "degree"

    return {
        "condition": condition,
        "text_fr": f"{french_in_city(city)} aujourd'hui, {fr_clause}. {fr_temp} {fr_unit}.",
        "text_en": f"In {city} today, {en_clause}. {en_temp} {en_unit}.",
        "words": [{"fr": fr, "en": en} for fr, en in _WORDS[condition]],
    }
