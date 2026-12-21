"""Give existing mistakes their real language (follow-up to issue #90).

0005 added `language` with the default "fr". This migration corrects the rows:

- A mistake on a question takes the question's language (exact).
- A mistake with no question (a chat correction) takes its learner's CURRENT
  target language. That is a best guess: the learner may have written the
  correction in another language before switching, and nothing on the old row
  says which.

Reverse: nothing to undo; 0005's reverse drops the column.
"""

from django.db import migrations
from django.db.models import OuterRef, Subquery

LANGUAGES = ("fr", "en")


def backfill(apps, schema_editor):
    db = schema_editor.connection.alias
    Mistake = apps.get_model("progress", "MistakeEntry")
    Question = apps.get_model("content", "Question")

    Mistake.objects.using(db).filter(question__isnull=False).update(
        language=Subquery(
            Question.objects.using(db).filter(pk=OuterRef("question_id")).values("language")[:1]
        )
    )
    for language in LANGUAGES:
        Mistake.objects.using(db).filter(
            question__isnull=True, user__target_language=language
        ).update(language=language)


class Migration(migrations.Migration):
    dependencies = [
        ("content", "0005_composite_indexes"),
        ("users", "0005_user_target_language"),
        ("progress", "0005_mistake_language"),
    ]

    operations = [migrations.RunPython(backfill, migrations.RunPython.noop)]
