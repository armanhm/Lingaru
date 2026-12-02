import pytest

from services.weather.bulletin import condition_for_code, round_degrees, weather_bulletin

FORECAST = {"code": 61, "high": 9.4, "low": 3.6}


@pytest.mark.parametrize(
    ("codes", "condition"),
    [
        ([0, 1], "clear"),
        ([2, 3], "cloudy"),
        ([45, 48], "fog"),
        (range(51, 58), "drizzle"),
        ([*range(61, 68), 80, 81, 82], "rain"),
        ([71, 73, 75, 77, 85, 86], "snow"),
        ([95, 96, 99], "storm"),
    ],
)
def test_each_group_maps_its_codes(codes, condition):
    for code in codes:
        assert condition_for_code(code) == condition


def test_unknown_code_is_cloudy():
    assert condition_for_code(1234) == "cloudy"
    assert weather_bulletin({"code": 1234, "high": 5, "low": 1}, "Lyon")["condition"] == "cloudy"


def test_bulletin_rounds_and_names_city():
    b = weather_bulletin(FORECAST, "Lyon")
    assert b["condition"] == "rain"
    assert b["text_fr"] == "À Lyon aujourd'hui, il pleut. Il fera entre 4 et 9 degrés."
    assert "Lyon" in b["text_en"]
    assert "between 4 and 9" in b["text_en"]


def test_degree_singular_and_negative():
    b = weather_bulletin({"code": 0, "high": 1.2, "low": -1.0}, "Brest")
    assert b["text_fr"] == "À Brest aujourd'hui, il fait beau. Il fera entre -1 et 1 degré."


def test_equal_temperatures_and_no_negative_zero():
    b = weather_bulletin({"code": 3, "high": 5.0, "low": 5.2}, "Nice")
    assert b["text_fr"].endswith("Il fera 5 degrés.")
    b = weather_bulletin({"code": 3, "high": 0.2, "low": -0.3}, "Nice")
    assert b["text_fr"].endswith("Il fera 0 degré.")


@pytest.mark.parametrize("code", [0, 3, 45, 51, 61, 71, 95])
def test_three_words_and_no_dash(code):
    b = weather_bulletin({"code": code, "high": 8, "low": 2}, "Paris")
    assert len(b["words"]) == 3
    for w in b["words"]:
        assert w["fr"] and w["en"]
    assert chr(0x2014) not in b["text_fr"] + b["text_en"]


def test_rain_words():
    words = weather_bulletin(FORECAST, "Lyon")["words"]
    assert {"fr": "la pluie", "en": "rain"} in words
    assert {"fr": "un parapluie", "en": "an umbrella"} in words
    assert {"fr": "il pleut", "en": "it is raining"} in words


@pytest.mark.parametrize(
    ("city", "start"),
    [
        ("Le Havre", "Au Havre aujourd'hui"),
        ("Le Mans", "Au Mans aujourd'hui"),
        ("Les Sables-d'Olonne", "Aux Sables-d'Olonne aujourd'hui"),
        ("La Rochelle", "À La Rochelle aujourd'hui"),
        ("Lens", "À Lens aujourd'hui"),
    ],
)
def test_bulletin_contracts_le_and_les(city, start):
    b = weather_bulletin(FORECAST, city)
    assert b["text_fr"].startswith(start)
    assert b["text_en"].startswith(f"In {city} today")


@pytest.mark.parametrize(("value", "rounded"), [(2.5, 3), (-2.5, -2), (-0.4, 0), (12.6, 13)])
def test_round_degrees_half_up(value, rounded):
    assert round_degrees(value) == rounded
