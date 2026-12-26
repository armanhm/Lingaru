from rest_framework import serializers

from .models import Badge, UserBadge, UserStats, XPTransaction
from .services import badge_current_value, get_level, get_next_level, live_streak


class LiveStreakField(serializers.Field):
    """The streak as it stands on the learner's own session day: 0 once it has lapsed.

    Reads the stats row's user (their time zone): load it with the row.
    """

    def __init__(self, **kwargs):
        super().__init__(source="*", read_only=True, **kwargs)

    def to_representation(self, stats):
        from apps.core.sessions.builder import session_date

        return live_streak(stats, session_date(stats.user))


class UserStatsSerializer(serializers.ModelSerializer):
    level_name = serializers.SerializerMethodField()
    current_streak = LiveStreakField()
    rank = serializers.IntegerField(read_only=True, required=False)
    next_level = serializers.SerializerMethodField()
    xp_to_next_level = serializers.SerializerMethodField()

    class Meta:
        model = UserStats
        fields = (
            "total_xp",
            "level",
            "level_name",
            "current_streak",
            "longest_streak",
            "streak_freeze_available",
            "last_active_date",
            "rank",
            "next_level",
            "xp_to_next_level",
        )

    def get_level_name(self, obj):
        name, _ = get_level(obj.total_xp)
        return name

    def get_next_level(self, obj):
        nxt = get_next_level(obj.total_xp)
        return nxt[0] if nxt else None

    def get_xp_to_next_level(self, obj):
        nxt = get_next_level(obj.total_xp)
        return nxt[1] if nxt else None


class BadgeSerializer(serializers.ModelSerializer):
    """An unearned badge with the learner's progress toward it.

    Needs ``stats`` and ``user`` in the serializer context. A shared
    ``progress_cache`` dict (optional) keeps one query per criteria_type.
    """

    current_value = serializers.SerializerMethodField()

    class Meta:
        model = Badge
        fields = (
            "id",
            "name",
            "description",
            "icon",
            "criteria_type",
            "criteria_value",
            "current_value",
        )

    def get_current_value(self, obj):
        value = badge_current_value(
            obj,
            self.context["stats"],
            self.context["user"],
            self.context.get("progress_cache"),
        )
        return min(value, obj.criteria_value)


class UserBadgeSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source="badge.name")
    description = serializers.CharField(source="badge.description")
    icon = serializers.CharField(source="badge.icon")
    criteria_type = serializers.CharField(source="badge.criteria_type")
    criteria_value = serializers.IntegerField(source="badge.criteria_value")

    class Meta:
        model = UserBadge
        fields = (
            "id",
            "name",
            "description",
            "icon",
            "criteria_type",
            "criteria_value",
            "earned_at",
        )


class AnnouncedSerializer(serializers.Serializer):
    """The ids (of UserBadge) of the badges a page has just shown."""

    ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1, max_value=2**63 - 1),
        allow_empty=False,
        max_length=100,
    )


ACTIVITY_LABELS = {
    "quiz_correct": "Quiz, correct answer",
    "quiz_perfect": "Quiz, perfect score",
    "lesson_complete": "Lesson completed",
    "streak_bonus": "Streak bonus",
    "conjugation_drill": "Conjugation drill",
    "srs_review": "SRS card reviewed",
    "dictation": "Dictation exercise",
    "pronunciation": "Pronunciation exercise",
    "ai_conversation": "AI conversation",
    "voice_chat": "Voice chat",
    "document_upload": "Document uploaded",
    "video_lesson": "Video lesson",
    "daily_bonus": "Daily login bonus",
}


class XPTransactionSerializer(serializers.ModelSerializer):
    description = serializers.SerializerMethodField()

    class Meta:
        model = XPTransaction
        fields = ("id", "activity_type", "description", "xp_amount", "source_id", "created_at")

    def get_description(self, obj):
        return ACTIVITY_LABELS.get(obj.activity_type, obj.activity_type.replace("_", " ").title())


class LeaderboardEntrySerializer(serializers.ModelSerializer):
    username = serializers.CharField(source="user.username")
    current_streak = LiveStreakField()

    class Meta:
        model = UserStats
        fields = ("username", "total_xp", "level", "current_streak")
