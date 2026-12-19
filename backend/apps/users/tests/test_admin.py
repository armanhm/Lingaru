"""The user admin shows the learner's language and profile fields (issue #117)."""

from django.contrib import admin
from django.contrib.auth import get_user_model

User = get_user_model()

PROFILE_FIELDS = ("target_language", "mode", "proficiency_level", "ui_language", "preferences")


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
