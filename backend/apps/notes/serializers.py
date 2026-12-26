from rest_framework import serializers

from .bank_fr import split_english
from .models import Note, NoteWord


class NoteWordSerializer(serializers.ModelSerializer):
    class Meta:
        model = NoteWord
        fields = ("id", "word", "definition", "example", "order")

    def to_representation(self, instance):
        data = super().to_representation(instance)
        definition, english = split_english(data["definition"])
        if english:
            data |= {"definition": definition, "english": english}
        return data


class _NoteSerializer(serializers.ModelSerializer):
    def to_representation(self, instance):
        data = super().to_representation(instance)
        if instance.language == "fr":
            # Only the day it was loaded (bank_fr.load_bank): nothing to show a learner.
            data["date"] = None
        return data


class NoteListSerializer(_NoteSerializer):
    # NoteListView annotates word_count, so the list is one query.
    word_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Note
        fields = ("id", "note_number", "date", "title", "word_count")


class NoteDetailSerializer(_NoteSerializer):
    words = NoteWordSerializer(many=True, read_only=True)

    class Meta:
        model = Note
        fields = ("id", "note_number", "date", "title", "words")
