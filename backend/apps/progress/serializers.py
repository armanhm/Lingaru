from rest_framework import serializers

from .models import MistakeEntry, ReviewLog, SRSCard
from .services import GAME_MISTAKE_TYPES, MAX_GAME_MISTAKES


class SRSCardSerializer(serializers.ModelSerializer):
    french = serializers.CharField(source="french_text", read_only=True)
    english = serializers.CharField(source="english_text", read_only=True)
    pronunciation = serializers.CharField(source="pronunciation_text", read_only=True)
    example_sentence = serializers.CharField(source="example_text", read_only=True)

    class Meta:
        model = SRSCard
        fields = (
            "id",
            "french",
            "english",
            "pronunciation",
            "example_sentence",
            "ease_factor",
            "interval_days",
            "next_review_at",
            "repetitions",
            "last_quality",
        )
        read_only_fields = fields


class SRSReviewSerializer(serializers.Serializer):
    """`rating`, or the `quality` (0 to 5) a page opened before the ratings still sends."""

    card_id = serializers.IntegerField()
    rating = serializers.ChoiceField(choices=ReviewLog.RATING_CHOICES, required=False)
    quality = serializers.IntegerField(min_value=0, max_value=5, required=False)
    # The page's own name for this answer: sent again with it, the answer counts once.
    ref = serializers.CharField(max_length=64, required=False, allow_blank=True)
    # When it was given, for an answer that had to wait for the network.
    answered_at = serializers.DateTimeField(required=False)

    def validate(self, attrs):
        if ("rating" in attrs) == ("quality" in attrs):
            raise serializers.ValidationError("Send either a rating or a quality.")
        return attrs


class SRSUndoSerializer(serializers.Serializer):
    card_id = serializers.IntegerField()
    # The answer to take back, as the review's reply names it.
    ref = serializers.CharField(max_length=64)
    # When it was taken back, for an undo that had to wait for the network.
    undone_at = serializers.DateTimeField(required=False)


class SRSSaveWordSerializer(serializers.Serializer):
    word = serializers.CharField(max_length=300)
    meaning = serializers.CharField(max_length=300)
    example = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")
    source = serializers.ChoiceField(choices=SRSCard.SOURCE_CHOICES)
    # The upper bound keeps an oversized id a 400, not a database error.
    source_id = serializers.IntegerField(min_value=1, max_value=2_147_483_647)


class MistakeEntrySerializer(serializers.ModelSerializer):
    # The question's prompt, else what a game asked (its word or meaning), else None.
    question_prompt = serializers.SerializerMethodField()

    class Meta:
        model = MistakeEntry
        fields = (
            "id",
            "question_prompt",
            "user_answer",
            "correct_answer",
            "mistake_type",
            "source",
            "created_at",
            "reviewed",
        )
        read_only_fields = fields

    def get_question_prompt(self, obj):
        if obj.question is not None:
            return obj.question.prompt
        return obj.prompt or None


# The longest text one game answer carries: a vocabulary row's own limit.
GAME_TEXT_MAX = 300


class GameMistakeSerializer(serializers.Serializer):
    """One wrong answer of a mini-game round."""

    # The upper bound keeps an oversized id a 400, not a database error.
    vocabulary_id = serializers.IntegerField(
        min_value=1, max_value=2_147_483_647, required=False, allow_null=True, default=None
    )
    prompt = serializers.CharField(
        max_length=GAME_TEXT_MAX, required=False, allow_blank=True, default=""
    )
    user_answer = serializers.CharField(max_length=GAME_TEXT_MAX, allow_blank=True)
    correct_answer = serializers.CharField(max_length=GAME_TEXT_MAX)
    mistake_type = serializers.ChoiceField(choices=MistakeEntry.MISTAKE_TYPE_CHOICES)


class GameMistakesSerializer(serializers.Serializer):
    """A mini-game round's wrong answers, sent once at its end."""

    source = serializers.ChoiceField(choices=sorted(GAME_MISTAKE_TYPES))
    mistakes = serializers.ListField(
        child=GameMistakeSerializer(), min_length=1, max_length=MAX_GAME_MISTAKES
    )

    def validate(self, attrs):
        allowed = GAME_MISTAKE_TYPES[attrs["source"]]
        if any(entry["mistake_type"] not in allowed for entry in attrs["mistakes"]):
            raise serializers.ValidationError({"mistakes": "A type this game does not make."})
        return attrs


class LessonResultSerializer(serializers.Serializer):
    """How the learner did in a lesson they completed; a lesson without questions sends none."""

    score = serializers.IntegerField(min_value=0, max_value=2_147_483_647, default=0)
    total_questions = serializers.IntegerField(min_value=0, max_value=2_147_483_647, default=0)


class MistakeMarkReviewedSerializer(serializers.Serializer):
    mistake_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1, max_value=2**63 - 1),
        min_length=1,
        max_length=100,
    )
