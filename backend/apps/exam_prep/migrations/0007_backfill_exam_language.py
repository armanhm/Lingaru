"""Give existing exam sessions and progress rows their real language (issue #90).

0006 added `language` with the default "fr". This migration corrects rows
that belong to another language:

- A session that has answers takes the language of the exercises it
  answered (the start view only ever served exercises in one language).
  A session with no answer takes its learner's current target language.
- A progress row takes the language of its learner's latest completed
  session in that section, else the learner's current target language.
  A row that mixed two languages (a learner who switched) is kept whole
  under that one language, never split.

Reverse: before 0006 drops the column and brings back the one-row-per-
(user, section) constraint, rows of one learner and section are merged:
sessions completed are added up, and the best score with its estimated
level is kept.
"""

from collections import Counter, defaultdict

from django.db import migrations

CHUNK = 500


def _update_by_language(model, db, pks_by_language):
    for language, pks in pks_by_language.items():
        for start in range(0, len(pks), CHUNK):
            model.objects.using(db).filter(pk__in=pks[start : start + CHUNK]).update(
                language=language
            )


def backfill(apps, schema_editor):
    db = schema_editor.connection.alias
    ExamSession = apps.get_model("exam_prep", "ExamSession")
    ExamResponse = apps.get_model("exam_prep", "ExamResponse")
    ExamProgress = apps.get_model("exam_prep", "ExamProgress")

    answered = defaultdict(Counter)
    for session_id, language in (
        ExamResponse.objects.using(db)
        .values_list("session_id", "exercise__language")
        .iterator()
    ):
        answered[session_id][language] += 1

    sessions = defaultdict(list)
    for pk, target in (
        ExamSession.objects.using(db).values_list("pk", "user__target_language").iterator()
    ):
        language = answered[pk].most_common(1)[0][0] if pk in answered else target
        if language:
            sessions[language].append(pk)
    _update_by_language(ExamSession, db, sessions)

    latest = {}
    for user_id, section, language in (
        ExamSession.objects.using(db)
        .filter(completed_at__isnull=False)
        .order_by("completed_at", "pk")
        .values_list("user_id", "section", "language")
        .iterator()
    ):
        latest[(user_id, section)] = language

    progress = defaultdict(list)
    for pk, user_id, section, target in (
        ExamProgress.objects.using(db)
        .values_list("pk", "user_id", "section", "user__target_language")
        .iterator()
    ):
        language = latest.get((user_id, section)) or target
        if language:
            progress[language].append(pk)
    _update_by_language(ExamProgress, db, progress)


def merge_progress_per_section(apps, schema_editor):
    db = schema_editor.connection.alias
    ExamProgress = apps.get_model("exam_prep", "ExamProgress")

    rows = defaultdict(list)
    for row in ExamProgress.objects.using(db).order_by("pk"):
        rows[(row.user_id, row.section)].append(row)
    for group in rows.values():
        if len(group) < 2:
            continue
        keep = max(group, key=lambda row: (row.best_score_pct, -row.pk))
        keep.sessions_completed = sum(row.sessions_completed for row in group)
        keep.save(update_fields=["sessions_completed"])
        ExamProgress.objects.using(db).filter(
            pk__in=[row.pk for row in group if row.pk != keep.pk]
        ).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("exam_prep", "0006_session_and_progress_language"),
        ("users", "0005_user_target_language"),
    ]

    operations = [
        migrations.RunPython(backfill, merge_progress_per_section),
    ]
