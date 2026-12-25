"""Question.source replaces the text marker at the start of a video question's prompt (#97)."""

import re

from django.db import migrations, models
from django.db.models import Value
from django.db.models.functions import Concat, Left

MARKER = "[VIDEO]"
# At the start of a prompt, with its spaces, however often it is there.
MARKERS = re.compile(rf"^(?:{re.escape(MARKER)}\s*)+")


def set_source_and_strip_marker(apps, schema_editor):
    Question = apps.get_model("content", "Question")
    rows = Question.objects.using(schema_editor.connection.alias)
    # Left() and not startswith: on SQLite startswith ignores the case.
    marked = rows.annotate(head=Left("prompt", len(MARKER))).filter(head=MARKER)
    for pk, prompt in list(marked.values_list("pk", "prompt")):
        rows.filter(pk=pk).update(source="video", prompt=MARKERS.sub("", prompt))
    # The quizzes made from a study note, by the note their lesson names.
    rows.filter(source="seed", lesson__content__has_key="note_id").update(source="llm")


def put_marker_back(apps, schema_editor):
    Question = apps.get_model("content", "Question")
    Question.objects.using(schema_editor.connection.alias).filter(source="video").update(
        prompt=Concat(Value(MARKER + " "), "prompt")
    )


class Migration(migrations.Migration):
    dependencies = [
        ("content", "0006_vocabulary_frequency_rank"),
    ]

    operations = [
        migrations.AddField(
            model_name="question",
            name="source",
            # The database default lets code without this field add a question.
            field=models.CharField(
                choices=[("seed", "Course"), ("video", "Lesson video"), ("llm", "AI")],
                db_default="seed",
                default="seed",
                max_length=10,
            ),
        ),
        migrations.RunPython(set_source_and_strip_marker, put_marker_back),
    ]
