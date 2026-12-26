import json
from zoneinfo import available_timezones

from django.contrib.auth import get_user_model
from rest_framework import serializers

from services.weather.geocoding import geocode_city

from .constants import SRS_NEW_PER_DAY_CHOICES, SRS_TARGET_CHOICES

User = get_user_model()

# Where the glass menu sits on a wide screen (preferences["menu_position"]);
# phones keep it at the bottom whatever is saved.
MENU_POSITIONS = ("bottom", "top", "left")

# Cards of the first page a learner may order or hide (preferences["today_widgets"]).
# The session card is always shown, so it has no id.
TODAY_WIDGET_IDS = (
    "path",
    "compass",
    "days",
    "word_of_day",
    "tcf",
    "flashcards",
    "quick_ask",
    # Older ids: still accepted for a page opened before the dashboard, and never
    # rewritten. The page reads rhythm as days and readiness as tcf, and skips daily_goal.
    "daily_goal",
    "readiness",
    "rhythm",
)
_TODAY_WIDGET_KEYS = frozenset({"order", "hidden"})


def _validate_choice(preferences, key, choices):
    choice = preferences.get(key)
    # By type too: False equals 0.
    if choice is not None and (type(choice) is not int or choice not in choices):
        raise serializers.ValidationError(f"Unknown {key}.")


def _validate_today_widgets(cfg):
    if cfg is None:
        return
    if not isinstance(cfg, dict):
        raise serializers.ValidationError("Invalid today_widgets configuration.")
    if set(cfg) - _TODAY_WIDGET_KEYS:
        raise serializers.ValidationError("Unknown today_widgets key.")
    for field in ("order", "hidden"):
        if field not in cfg:
            continue
        items = cfg[field]
        if not isinstance(items, list):
            raise serializers.ValidationError(f"today_widgets.{field} must be a list.")
        if any(not isinstance(item, str) or item not in TODAY_WIDGET_IDS for item in items):
            raise serializers.ValidationError(f"Unknown widget id in today_widgets.{field}.")
        if len(set(items)) != len(items):
            raise serializers.ValidationError(f"Duplicate widget id in today_widgets.{field}.")


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)
    password_confirm = serializers.CharField(write_only=True)

    class Meta:
        model = User
        fields = ("username", "email", "password", "password_confirm")

    def validate(self, attrs):
        if attrs["password"] != attrs["password_confirm"]:
            raise serializers.ValidationError({"password_confirm": "Passwords do not match."})
        return attrs

    def create(self, validated_data):
        validated_data.pop("password_confirm")
        # New sign-ups are inactive by default. An admin must approve them
        # in Django admin (toggle `is_active`) before they can log in.
        # Superusers / accounts created via createsuperuser are already
        # active because that bypasses this serializer.
        user = User.objects.create_user(**validated_data)
        user.is_active = False
        user.save(update_fields=["is_active"])
        return user


# Merged preferences stay small: they are one learner's settings, not storage.
PREFERENCES_MAX_BYTES = 16 * 1024


def merge_preferences(stored, incoming: dict) -> dict:
    """Stored preferences updated key by key; a key sent as None is removed.

    A stored value that is not an object (an older row, or one edited in the admin)
    is treated as empty, so it can never block a save.
    """
    base = stored if isinstance(stored, dict) else {}
    merged = {**base, **incoming}
    return {k: v for k, v in merged.items() if v is not None}


class UserSerializer(serializers.ModelSerializer):
    # Whether the account can confirm with a password (one made by the bot has none).
    has_password = serializers.BooleanField(source="has_usable_password", read_only=True)

    class Meta:
        model = User
        fields = (
            "id",
            "username",
            "first_name",
            "email",
            "telegram_id",
            "native_language",
            "target_language",
            "target_level",
            "daily_goal_minutes",
            "preferences",
            "mode",
            "proficiency_level",
            "ui_language",
            "city",
            "city_lat",
            "city_lon",
            "timezone",
            "tcf_target_nclc",
            "tcf_exam_date",
            "correct_chat_messages",
            "date_joined",
            "is_staff",
            "has_password",
        )
        # first_name is not set through this API: an admin sets it, or the Telegram
        # bot from the Telegram profile when it creates the account (Today greets with it).
        # telegram_id is set by the bot or an admin.
        read_only_fields = (
            "id",
            "first_name",
            "telegram_id",
            "date_joined",
            "is_staff",
            "city_lat",
            "city_lon",
        )

    def validate_timezone(self, value):
        if value not in available_timezones():
            raise serializers.ValidationError("Unknown timezone.")
        return value

    def validate_preferences(self, value):
        # Only known preference keys are checked; other keys pass through untouched.
        if not isinstance(value, dict):
            raise serializers.ValidationError("Preferences must be an object.")
        if "menu_position" in value and value["menu_position"] not in MENU_POSITIONS:
            raise serializers.ValidationError("Unknown menu position.")
        if "today_widgets" in value:
            _validate_today_widgets(value["today_widgets"])
        _validate_choice(value, "srs_new_per_day", SRS_NEW_PER_DAY_CHOICES)
        _validate_choice(value, "srs_target", SRS_TARGET_CHOICES)
        return value

    def update(self, instance, validated_data):
        # Preferences merge key by key, so a save from a stale tab or another device
        # (Today's widgets, the Settings menu) never wipes a key it did not send.
        # A key sent as null is removed (today_widgets null: back to the mode defaults).
        if "preferences" in validated_data:
            validated_data["preferences"] = merge_preferences(
                instance.preferences, validated_data["preferences"]
            )
        return super().update(instance, validated_data)

    def validate(self, attrs):
        if "preferences" in attrs and self.instance is not None:
            merged = merge_preferences(self.instance.preferences, attrs["preferences"])
            if len(json.dumps(merged)) > PREFERENCES_MAX_BYTES:
                raise serializers.ValidationError({"preferences": ["Preferences are too large."]})
        if "city" in attrs:
            name = attrs["city"].strip()
            if self.instance is not None and name == self.instance.city:
                attrs.pop("city")
            elif not name:
                attrs.update(city="", city_lat=None, city_lon=None)
            else:
                found = geocode_city(name)
                if found is None:
                    raise serializers.ValidationError({"city": ["City not found."]})
                lat, lon, display = found
                attrs.update(city=display, city_lat=lat, city_lon=lon)
        return attrs
