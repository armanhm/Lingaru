import pytest
from django.urls import reverse
from rest_framework.test import APIClient


@pytest.fixture
def client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


def _patch(client, data):
    return client.patch(reverse("users:me"), data, format="json")


def test_today_widgets_save_preserves_menu_position_and_other_preferences(client, user):
    user.preferences = {"menu_position": "left", "flashcard_count": 20}
    user.save(update_fields=["preferences"])

    updated = {
        **user.preferences,
        "today_widgets": {
            "order": ["readiness", "daily_goal", "word_of_day", "rhythm", "quick_ask"],
            "hidden": ["quick_ask"],
        },
    }
    resp = _patch(client, {"preferences": updated})
    assert resp.status_code == 200
    assert resp.data["preferences"] == updated

    user.refresh_from_db()
    assert user.preferences["menu_position"] == "left"
    assert user.preferences["flashcard_count"] == 20
    assert user.preferences["today_widgets"] == updated["today_widgets"]


def test_today_widgets_none_resets_to_mode_defaults_while_keeping_menu_position(client, user):
    user.preferences = {
        "menu_position": "top",
        "today_widgets": {"order": ["rhythm"], "hidden": ["daily_goal"]},
    }
    user.save(update_fields=["preferences"])

    resp = _patch(client, {"preferences": {**user.preferences, "today_widgets": None}})
    assert resp.status_code == 200
    user.refresh_from_db()
    assert user.preferences["menu_position"] == "top"
    assert user.preferences["today_widgets"] is None


@pytest.mark.parametrize(
    "bad",
    [
        "daily_goal",
        ["daily_goal"],
        42,
        {"order": ["unknown_widget"]},
        {"hidden": ["daily_goal", "bogus"]},
        {"order": "daily_goal"},
        {"hidden": "rhythm"},
        {"order": ["daily_goal", "daily_goal"]},
        {"hidden": ["rhythm", "rhythm"]},
        {"order": [123]},
        {"extra_key": True},
    ],
)
def test_invalid_today_widgets_rejected_without_losing_existing_preferences(client, user, bad):
    original = {"menu_position": "left", "daily_reminder": True}
    user.preferences = dict(original)
    user.save(update_fields=["preferences"])

    resp = _patch(client, {"preferences": {**original, "today_widgets": bad}})
    assert resp.status_code == 400
    assert "preferences" in resp.data

    user.refresh_from_db()
    assert user.preferences == original
