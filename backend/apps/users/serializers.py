from zoneinfo import available_timezones

from django.contrib.auth import get_user_model
from rest_framework import serializers

from services.weather.geocoding import geocode_city

User = get_user_model()

# Where the glass menu sits on a wide screen (preferences["menu_position"]);
# phones keep it at the bottom whatever is saved.
MENU_POSITIONS = ("bottom", "top", "left")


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


class UserSerializer(serializers.ModelSerializer):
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
        )
        # first_name is not set through this API: an admin sets it, or the Telegram
        # bot from the Telegram profile when it creates the account (Today greets with it).
        read_only_fields = ("id", "first_name", "date_joined", "is_staff", "city_lat", "city_lon")

    def validate_timezone(self, value):
        if value not in available_timezones():
            raise serializers.ValidationError("Unknown timezone.")
        return value

    def validate_preferences(self, value):
        # Only the menu's place is checked; the other keys are the client's own.
        if isinstance(value, dict) and "menu_position" in value:
            if value["menu_position"] not in MENU_POSITIONS:
                raise serializers.ValidationError("Unknown menu position.")
        return value

    def validate(self, attrs):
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
