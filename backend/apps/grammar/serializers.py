from rest_framework import serializers

from apps.core.grading import MAX_ANSWER_LENGTH
from apps.core.sampling import mixed

from .models import (
    GrammarCategory,
    GrammarDrillItem,
    GrammarMastery,
    GrammarSession,
    GrammarTopic,
    TopicVideo,
)
from .scoring import status_for


class GrammarCategorySerializer(serializers.ModelSerializer):
    topic_count = serializers.SerializerMethodField()

    class Meta:
        model = GrammarCategory
        fields = ("id", "name", "slug", "description", "icon", "order", "topic_count")

    def get_topic_count(self, obj):
        # CategoryListView annotates the count, so the list is one query.
        annotated = getattr(obj, "topic_count_annotated", None)
        if annotated is not None:
            return annotated
        return obj.topics.filter(is_active=True).count()


class GrammarTopicListSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True)
    category_slug = serializers.CharField(source="category.slug", read_only=True)
    category_icon = serializers.CharField(source="category.icon", read_only=True)
    drill_count = serializers.SerializerMethodField()
    mastery = serializers.SerializerMethodField()
    status = serializers.SerializerMethodField()

    class Meta:
        model = GrammarTopic
        fields = (
            "id",
            "title",
            "slug",
            "summary",
            "cefr_level",
            "formula",
            "category_name",
            "category_slug",
            "category_icon",
            "drill_count",
            "mastery",
            "status",
        )

    def get_drill_count(self, obj):
        # The view annotates the queryset with drill_count so a 20-topic list
        # is one COUNT, not 20. Fall back to .count() for unannotated callers.
        annotated = getattr(obj, "drill_count_annotated", None)
        if annotated is not None:
            return annotated
        return obj.drills.count()

    def _user_mastery(self, obj):
        request = self.context.get("request")
        if not request or not request.user.is_authenticated:
            return None
        # The view prefetches mastery_records pre-filtered to the requesting
        # user, populating `_prefetched_user_mastery` as a 0/1-item list. If
        # the prefetch is present we never hit the DB here.
        prefetched = getattr(obj, "_prefetched_user_mastery", None)
        if prefetched is not None:
            return prefetched[0] if prefetched else None
        return GrammarMastery.objects.filter(user=request.user, topic=obj).first()

    def get_mastery(self, obj):
        m = self._user_mastery(obj)
        return round(m.mastery_score, 1) if m else 0

    def get_status(self, obj):
        return status_for(self._user_mastery(obj))


class TopicVideoSerializer(serializers.ModelSerializer):
    # Full addresses, as for the audio (apps.media), because of the request in the context.
    url = serializers.FileField(source="video", read_only=True)
    cover_url = serializers.FileField(source="cover", read_only=True)

    class Meta:
        model = TopicVideo
        fields = ("url", "cover_url", "seconds", "width", "height", "transcript")


class GrammarTopicDetailSerializer(GrammarTopicListSerializer):
    video = TopicVideoSerializer(read_only=True)  # null when the topic has none

    class Meta(GrammarTopicListSerializer.Meta):
        fields = GrammarTopicListSerializer.Meta.fields + (
            "explanation",
            "examples",
            "exceptions",
            "common_mistakes",
            "video",
        )


class GrammarDrillItemSerializer(serializers.ModelSerializer):
    """Drill item. The correct_answer is included so the page can show it beside a wrong
    answer; the server decides whether an answer is right (SubmitAnswerView).

    Used once per session, when it starts: the options are mixed here, and the session
    keeps their order (`GrammarSession.items`), so it is the same when it is reopened."""

    options = serializers.SerializerMethodField()

    class Meta:
        model = GrammarDrillItem
        fields = ("id", "type", "prompt", "correct_answer", "options", "explanation", "difficulty")

    def get_options(self, obj):
        return mixed(obj.options)


class SessionTopicSerializer(serializers.ModelSerializer):
    """What the drill page needs of its topic."""

    class Meta:
        model = GrammarTopic
        fields = ("id", "title", "slug", "cefr_level")


class StartSessionSerializer(serializers.Serializer):
    topic_id = serializers.IntegerField(required=False, allow_null=True)
    mode = serializers.ChoiceField(choices=GrammarSession.MODE_CHOICES, default="drill")


class SubmitAnswerSerializer(serializers.Serializer):
    drill_item_id = serializers.IntegerField()
    user_answer = serializers.CharField(allow_blank=True, max_length=MAX_ANSWER_LENGTH)


class CompleteSessionSerializer(serializers.ModelSerializer):
    accuracy = serializers.SerializerMethodField()
    mastery_delta = serializers.SerializerMethodField()
    new_status = serializers.SerializerMethodField()

    class Meta:
        model = GrammarSession
        fields = (
            "id",
            "mode",
            "score",
            "total",
            "accuracy",
            "mastery_before",
            "mastery_after",
            "mastery_delta",
            "new_status",
            "completed_at",
        )

    def get_accuracy(self, obj):
        return round((obj.score / obj.total) * 100, 1) if obj.total else 0

    def get_mastery_delta(self, obj):
        if obj.mastery_before is None or obj.mastery_after is None:
            return 0
        return round(obj.mastery_after - obj.mastery_before, 1)

    def get_new_status(self, obj):
        if not obj.topic:
            return None
        m = GrammarMastery.objects.filter(user=obj.user, topic=obj.topic).first()
        return status_for(m)
