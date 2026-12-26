from rest_framework import serializers
from rest_framework.fields import empty

from services.stt.fields import RecordingField

from .corrections import public_corrections
from .mentions import MENTION_MODES
from .models import Conversation, Message


class LevelField(serializers.ChoiceField):
    """The level the learner chose for the chat: "" is back to the automatic one; a field that
    is missing or null is no news. In form data DRF would read an empty field as null."""

    def __init__(self, **kwargs):
        super().__init__(
            choices=Conversation.LEVEL_CHOICES,
            required=False,
            allow_null=True,
            allow_blank=True,
            **kwargs,
        )

    def get_value(self, dictionary):
        return dictionary.get(self.field_name, empty)


class ChatRequestSerializer(serializers.Serializer):
    MODE_CHOICES = [
        ("conversation", "Conversation"),
        ("grammar_correction", "Grammar Correction"),
        ("grammar_explanation", "Grammar Explanation"),
        ("roleplay_hotel", "Roleplay: Hotel"),
        ("roleplay_airport", "Roleplay: Airport"),
        ("roleplay_bank", "Roleplay: Bank"),
        ("roleplay_school", "Roleplay: School"),
        ("roleplay_job_interview", "Roleplay: Job Interview"),
        ("roleplay_restaurant", "Roleplay: Restaurant"),
        ("roleplay_doctor", "Roleplay: Doctor"),
        ("roleplay_market", "Roleplay: Market"),
        ("roleplay_train", "Roleplay: Train Station"),
        ("roleplay_pharmacy", "Roleplay: Pharmacy"),
        ("roleplay_deli", "Roleplay: Deli"),
    ]

    message = serializers.CharField(min_length=1)
    mode = serializers.ChoiceField(choices=MODE_CHOICES, default="conversation")
    conversation_id = serializers.IntegerField(required=False, allow_null=True)
    agent_slug = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    # The key of the @-mention that counts. It chooses the turn's mode, whatever `mode` says.
    mention = serializers.ChoiceField(choices=list(MENTION_MODES), required=False, allow_null=True)
    # A page from before `mention` sends False with an @-mention, whose instruction is then in
    # the message itself.
    check_mistakes = serializers.BooleanField(required=False, default=True)
    level = LevelField()
    # In a session the grammar coach leads: whether the learner sees the open question. False
    # while the page still shows the verdict on the one before.
    question_shown = serializers.BooleanField(required=False, default=True)


class MessageSerializer(serializers.ModelSerializer):
    corrections = serializers.SerializerMethodField()

    class Meta:
        model = Message
        fields = (
            "id",
            "role",
            "content",
            "blocks",
            "provider",
            "tokens_used",
            "corrections",
            "correction_status",
            "created_at",
        )

    def get_corrections(self, message) -> list[dict]:
        return public_corrections(message)


class ConversationListSerializer(serializers.ModelSerializer):
    message_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Conversation
        fields = ("id", "title", "context", "created_at", "message_count")


class ImageQueryRequestSerializer(serializers.Serializer):
    image = serializers.ImageField()
    question = serializers.CharField(required=False, default="", allow_blank=True)
    conversation_id = serializers.IntegerField(required=False, allow_null=True)
    # A page from before sends none.
    mode = serializers.ChoiceField(
        choices=ChatRequestSerializer.MODE_CHOICES, default="conversation"
    )
    level = LevelField()


class VoiceChatRequestSerializer(serializers.Serializer):
    audio = RecordingField()
    conversation_id = serializers.IntegerField(required=False, allow_null=True)
    # A page from before sends "conversation" only.
    mode = serializers.ChoiceField(
        choices=ChatRequestSerializer.MODE_CHOICES, default="conversation"
    )
    level = LevelField()


class ConversationDetailSerializer(serializers.ModelSerializer):
    """The conversation itself; the detail view adds a page of its messages (#79)."""

    class Meta:
        model = Conversation
        fields = ("id", "title", "context", "created_at")


class MessagePageQuerySerializer(serializers.Serializer):
    """The detail view's query: the page before a message id, and its size."""

    before = serializers.IntegerField(required=False, min_value=1)
    limit = serializers.IntegerField(required=False, min_value=1)
