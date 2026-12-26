from rest_framework import serializers

from .magazine import MAGAZINE_KEY
from .models import DiscoverCard


class DiscoverCardSerializer(serializers.ModelSerializer):
    seen = serializers.BooleanField(read_only=True, default=False)
    interacted = serializers.BooleanField(read_only=True, default=False)

    class Meta:
        model = DiscoverCard
        fields = (
            "id",
            "type",
            "title",
            "summary",
            "content_json",
            "source_url",
            "image_url",
            "generated_at",
            "expires_at",
            "topic",
            "level",
            "language",
            "seen",
            "interacted",
        )


class NewsListSerializer(serializers.ModelSerializer):
    """Lean shape for the /api/news/ list, drops the heavy content_json."""

    seen = serializers.BooleanField(read_only=True, default=False)
    interacted = serializers.BooleanField(read_only=True, default=False)
    read_minutes = serializers.SerializerMethodField()
    source_name = serializers.SerializerMethodField()
    source_domain = serializers.SerializerMethodField()
    is_magazine = serializers.SerializerMethodField()
    in_today_session = serializers.SerializerMethodField()

    class Meta:
        model = DiscoverCard
        fields = (
            "id",
            "title",
            "summary",
            "topic",
            "level",
            "source_url",
            "source_name",
            "source_domain",
            "is_magazine",
            "image_url",
            "generated_at",
            "read_minutes",
            "seen",
            "interacted",
            "in_today_session",
        )

    def get_in_today_session(self, obj):
        today_id = self.context.get("today_article_id")
        return today_id is not None and obj.id == today_id

    def _content(self, obj):
        # Memoize the content_json dict on the obj for the lifetime of the
        # serializer pass. Without this, each of the three derived fields
        # below re-reads obj.content_json from the row (it's a JSONField, so
        # the dict is in-process, but the .get() chain was still firing for
        # every field × every row). One read per row instead of three.
        cached = getattr(obj, "_content_cache", None)
        if cached is None:
            cached = obj.content_json or {}
            obj._content_cache = cached
        return cached

    def get_read_minutes(self, obj):
        article = self._content(obj).get("article_fr", "")
        words = len(article.split()) if article else 0
        # Roughly 130 words/min for B1-B2 reader
        return max(1, round(words / 130))

    def get_source_name(self, obj):
        return self._content(obj).get("source_name") or ""

    def get_source_domain(self, obj):
        return self._content(obj).get("source_domain") or ""

    def get_is_magazine(self, obj):
        return MAGAZINE_KEY in self._content(obj)


class NewsDetailSerializer(serializers.ModelSerializer):
    """Full shape for /api/news/<id>/, includes vocab, expressions, grammar."""

    seen = serializers.BooleanField(read_only=True, default=False)
    interacted = serializers.BooleanField(read_only=True, default=False)
    article_fr = serializers.SerializerMethodField()
    article_en = serializers.SerializerMethodField()
    vocabulary = serializers.SerializerMethodField()
    expressions = serializers.SerializerMethodField()
    grammar_points = serializers.SerializerMethodField()
    read_minutes = serializers.SerializerMethodField()
    source_name = serializers.SerializerMethodField()
    source_domain = serializers.SerializerMethodField()
    is_magazine = serializers.SerializerMethodField()

    class Meta:
        model = DiscoverCard
        fields = (
            "id",
            "title",
            "summary",
            "topic",
            "level",
            "source_url",
            "source_name",
            "source_domain",
            "is_magazine",
            "image_url",
            "generated_at",
            "article_fr",
            "article_en",
            "vocabulary",
            "expressions",
            "grammar_points",
            "read_minutes",
            "seen",
            "interacted",
        )

    def _content(self, obj):
        return obj.content_json or {}

    def get_article_fr(self, obj):
        return self._content(obj).get("article_fr", "")

    def get_article_en(self, obj):
        return self._content(obj).get("article_en", "")

    def get_vocabulary(self, obj):
        return self._content(obj).get("vocabulary", [])

    def get_expressions(self, obj):
        return self._content(obj).get("expressions", [])

    def get_grammar_points(self, obj):
        return self._content(obj).get("grammar_points", [])

    def get_read_minutes(self, obj):
        article = self._content(obj).get("article_fr", "")
        words = len(article.split()) if article else 0
        return max(1, round(words / 130))

    def get_source_name(self, obj):
        return self._content(obj).get("source_name") or ""

    def get_source_domain(self, obj):
        return self._content(obj).get("source_domain") or ""

    def get_is_magazine(self, obj):
        return MAGAZINE_KEY in self._content(obj)
