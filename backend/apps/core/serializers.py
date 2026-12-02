from rest_framework import serializers

from .models import Attempt, MapPoint


class MapPointSerializer(serializers.ModelSerializer):
    class Meta:
        model = MapPoint
        fields = ["key", "kind", "label_fr", "label_en", "cefr_level"]


class LastMistakeSerializer(serializers.ModelSerializer):
    class Meta:
        model = Attempt
        fields = ["prompt", "user_answer", "expected_answer", "source", "created_at"]
