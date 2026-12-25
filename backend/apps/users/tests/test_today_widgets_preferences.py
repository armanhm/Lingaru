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
    # Null deletes the saved layout, so the board falls back to the mode defaults.
    assert user.preferences == {"menu_position": "top"}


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
        # The session card cannot be hidden or moved, so it has no id.
        {"order": ["path", "session"]},
        {"hidden": ["session"]},
        {"order": ["path", "path"]},
        {"order": ["Path"]},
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


WIDGETS = {
    "order": ["readiness", "daily_goal", "word_of_day", "rhythm", "quick_ask"],
    "hidden": ["quick_ask"],
}


def test_a_widgets_only_save_merges_and_keeps_a_newer_menu_position(client, user):
    # Another tab or device moved the menu after this one loaded.
    user.preferences = {"menu_position": "left", "flashcard_count": 20}
    user.save(update_fields=["preferences"])

    resp = _patch(client, {"preferences": {"today_widgets": WIDGETS}})
    assert resp.status_code == 200
    expected = {"menu_position": "left", "flashcard_count": 20, "today_widgets": WIDGETS}
    assert resp.data["preferences"] == expected
    user.refresh_from_db()
    assert user.preferences == expected


NEW_WIDGETS = {
    "order": ["path", "compass", "days", "word_of_day", "tcf", "flashcards", "quick_ask"],
    "hidden": ["tcf", "quick_ask"],
}


@pytest.mark.parametrize(
    "widgets",
    [
        pytest.param(NEW_WIDGETS, id="new"),
        # A page opened before the dashboard came still sends the ids it knows.
        pytest.param(WIDGETS, id="old"),
        pytest.param(
            {
                "order": ["rhythm", "path", "readiness", "days", "daily_goal", "tcf"],
                "hidden": ["readiness", "daily_goal", "flashcards"],
            },
            id="mix",
        ),
    ],
)
def test_old_and_new_widget_ids_are_saved_as_sent(client, user, widgets):
    user.preferences = {"menu_position": "left", "flashcard_count": 20}
    user.save(update_fields=["preferences"])

    resp = _patch(client, {"preferences": {"today_widgets": widgets}})
    assert resp.status_code == 200
    expected = {"menu_position": "left", "flashcard_count": 20, "today_widgets": widgets}
    assert resp.data["preferences"] == expected
    user.refresh_from_db()
    assert user.preferences == expected


def test_a_stored_old_choice_is_never_rewritten(client, user):
    # The page reads old ids as new ones; the server returns and keeps what was saved.
    user.preferences = {"menu_position": "bottom", "today_widgets": WIDGETS}
    user.save(update_fields=["preferences"])

    assert client.get(reverse("users:me")).data["preferences"]["today_widgets"] == WIDGETS
    assert _patch(client, {"preferences": {"menu_position": "top"}}).status_code == 200
    user.refresh_from_db()
    assert user.preferences == {"menu_position": "top", "today_widgets": WIDGETS}


def test_a_null_today_widgets_removes_the_key_and_keeps_menu_position(client, user):
    user.preferences = {"menu_position": "left", "today_widgets": WIDGETS}
    user.save(update_fields=["preferences"])

    resp = _patch(client, {"preferences": {"today_widgets": None}})
    assert resp.status_code == 200
    user.refresh_from_db()
    assert user.preferences == {"menu_position": "left"}


def test_a_menu_only_save_keeps_the_saved_widgets(client, user):
    user.preferences = {"menu_position": "bottom", "today_widgets": WIDGETS}
    user.save(update_fields=["preferences"])

    resp = _patch(client, {"preferences": {"menu_position": "top"}})
    assert resp.status_code == 200
    user.refresh_from_db()
    assert user.preferences == {"menu_position": "top", "today_widgets": WIDGETS}


def test_the_settings_full_object_menu_save_still_works(client, user):
    # Settings sends every saved preference with the new menu position.
    user.preferences = {"menu_position": "bottom", "flashcard_count": 25, "today_widgets": WIDGETS}
    user.save(update_fields=["preferences"])

    resp = _patch(client, {"preferences": {**user.preferences, "menu_position": "left"}})
    assert resp.status_code == 200
    user.refresh_from_db()
    assert user.preferences == {
        "menu_position": "left",
        "flashcard_count": 25,
        "today_widgets": WIDGETS,
    }


@pytest.mark.parametrize("bad", ["left", ["menu_position"], 3])
def test_preferences_that_are_not_an_object_are_refused(client, user, bad):
    user.preferences = {"menu_position": "left"}
    user.save(update_fields=["preferences"])

    resp = _patch(client, {"preferences": bad})
    assert resp.status_code == 400
    assert "preferences" in resp.data
    user.refresh_from_db()
    assert user.preferences == {"menu_position": "left"}


def test_a_saved_non_object_preferences_value_does_not_block_new_saves(client, user):
    # An older row (or the admin form) may hold a non-object; merging starts afresh.
    user.preferences = ["left"]
    user.save(update_fields=["preferences"])

    resp = _patch(client, {"preferences": {"menu_position": "top"}})
    assert resp.status_code == 200

    user.refresh_from_db()
    assert user.preferences == {"menu_position": "top"}


def test_merged_preferences_have_a_size_limit(client, user):
    user.preferences = {"menu_position": "left", "notes": "x" * 15000}
    user.save(update_fields=["preferences"])

    resp = _patch(client, {"preferences": {"more": "y" * 2000}})
    assert resp.status_code == 400
    assert "preferences" in resp.data

    user.refresh_from_db()
    assert "more" not in user.preferences
    assert user.preferences["menu_position"] == "left"
