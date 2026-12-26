import re

from rest_framework import serializers

from .models import MyNote

MAX_TAGS = 20
MAX_TAG_LENGTH = 40
PREVIEW_LENGTH = 140

_MARKS = re.compile(r"\*{1,3}|~~|`+")
# A single * opens italic only where a word starts: not in "5*3", "(*)" or "mot*,".
_BEFORE_ITALIC = " \t([{«“‘\"'’~"
_CLOSING = ")]},;:!?»”"


def _preview(text):
    """The start of a note. On its last line, bold and italic written with *, struck
    and code text that the cut leaves open is closed."""
    if len(text) <= PREVIEW_LENGTH:
        return text
    cut = text[:PREVIEW_LENGTH].rstrip("*~` \n")
    line = cut[cut.rfind("\n") + 1 :]
    still_open = []
    for match in _MARKS.finditer(line):
        mark, before, after = match.group(), line[: match.start()][-1:], line[match.end()]
        if still_open and still_open[-1][0] == "`" and mark != still_open[-1]:
            continue  # inside code every other mark is plain text
        # The mark itself, or a run that closes several at once: "**bien *que***".
        closes = [
            i for i in range(len(still_open)) if mark in (still_open[i], "".join(still_open[i:]))
        ]
        if closes:
            del still_open[closes[0] :]
        elif mark == "*" and (before not in _BEFORE_ITALIC or after in _CLOSING):
            continue
        elif not after.isspace():
            still_open.append(mark)
    return cut + "".join(reversed(still_open))


def _normalize_tags(raw):
    if not isinstance(raw, list):
        raise serializers.ValidationError("tags must be a list of strings.")
    cleaned = []
    seen = set()
    for item in raw:
        if not isinstance(item, str):
            raise serializers.ValidationError("each tag must be a string.")
        tag = item.strip().lower()
        if not tag:
            continue
        if len(tag) > MAX_TAG_LENGTH:
            raise serializers.ValidationError(
                f"each tag must be at most {MAX_TAG_LENGTH} characters."
            )
        if tag in seen:
            continue
        seen.add(tag)
        cleaned.append(tag)
    if len(cleaned) > MAX_TAGS:
        raise serializers.ValidationError(f"at most {MAX_TAGS} tags allowed.")
    return cleaned


class MyNoteListSerializer(serializers.ModelSerializer):
    body_preview = serializers.SerializerMethodField()

    class Meta:
        model = MyNote
        fields = (
            "id",
            "title",
            "kind",
            "tags",
            "language",
            "is_favorite",
            "is_public",
            "updated_at",
            "body_preview",
        )

    def get_body_preview(self, obj):
        return _preview(obj.body_markdown or "")


class MyNoteDetailSerializer(serializers.ModelSerializer):
    title = serializers.CharField(max_length=200, allow_blank=False, trim_whitespace=True)

    class Meta:
        model = MyNote
        fields = (
            "id",
            "title",
            "kind",
            "body_markdown",
            "tags",
            "language",
            "is_favorite",
            "is_public",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")

    def validate_tags(self, value):
        return _normalize_tags(value)
