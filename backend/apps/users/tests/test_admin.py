"""The user admin shows the learner's language and profile fields (issue #117)."""

import pytest
from django.contrib import admin
from django.contrib.auth import get_user_model
from django.urls import reverse

from tests.factories import UserFactory

User = get_user_model()

PROFILE_FIELDS = (
    "target_language",
    "mode",
    "proficiency_level",
    "ui_language",
    "preferences",
    "timezone",
    "tcf_target_nclc",
    "tcf_exam_date",
)


def _fieldset_fields(model_admin):
    return {name for _, opts in model_admin.fieldsets for name in opts["fields"]}


def test_user_admin_form_holds_the_profile_fields():
    fields = _fieldset_fields(admin.site._registry[User])
    for name in PROFILE_FIELDS:
        assert name in fields, name


def test_user_admin_lists_and_filters_language_and_mode():
    model_admin = admin.site._registry[User]
    for name in ("target_language", "mode"):
        assert name in model_admin.list_display, name
    for name in ("target_language", "mode", "proficiency_level", "ui_language"):
        assert name in model_admin.list_filter, name


def test_proficiency_choices_are_the_levels_plus_unsure():
    assert User.PROFICIENCY_CHOICES[:-1] == User.LEVEL_CHOICES
    assert User.PROFICIENCY_CHOICES[-1][0] == "unsure"


def test_ui_language_help_text_does_not_say_french_only():
    help_text = User._meta.get_field("ui_language").help_text
    assert "always French" not in help_text
    assert "target_language" in help_text


def _change_form_data(user, **overrides):
    data = {
        "username": user.username,
        "email": user.email,
        "first_name": "",
        "last_name": "",
        "is_active": "on",
        "date_joined_0": "2026-12-01",
        "date_joined_1": "10:00:00",
        "last_login_0": "",
        "last_login_1": "",
        "telegram_id": "",
        "target_language": "fr",
        "native_language": "en",
        "ui_language": "",
        "target_level": "B2",
        "proficiency_level": "",
        "mode": "",
        "daily_goal_minutes": "15",
        "preferences": "",
    }
    data.update(overrides)
    return data


@pytest.mark.django_db
def test_clearing_preferences_in_the_admin_saves_an_empty_dict(client):
    staff = User.objects.create_superuser("staff_admin", "staff_admin@example.com", "pw12345!x")
    learner = UserFactory()
    learner.preferences = {"theme": "sky"}
    learner.save()
    client.force_login(staff)

    response = client.post(
        reverse("admin:users_user_change", args=[learner.pk]),
        _change_form_data(learner, preferences=""),
    )

    assert response.status_code == 302, response.content[:2000]
    learner.refresh_from_db()
    assert learner.preferences == {}


@pytest.mark.django_db
def test_preferences_stay_editable_in_the_admin(client):
    staff = User.objects.create_superuser("staff_admin2", "staff_admin2@example.com", "pw12345!x")
    learner = UserFactory()
    client.force_login(staff)

    response = client.post(
        reverse("admin:users_user_change", args=[learner.pk]),
        _change_form_data(learner, preferences='{"theme": "sky"}'),
    )

    assert response.status_code == 302, response.content[:2000]
    learner.refresh_from_db()
    assert learner.preferences == {"theme": "sky"}
