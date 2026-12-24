"""Give every exam session its weight, and single writing tasks their level ceiling.

Both rules are a frozen copy of `apps/exam_prep/levels.py` as of this
migration, and the thresholds of `scoring.py`: later changes there must not
change what this one does.

- Exam sessions, completed or open, get their weight from `kind` and `timed`.
  Practice rows keep the default.
- A completed writing test of one task gets the ceiling of its task, read from
  the drawn exercise. When that exercise is gone, or the stored JSON is not in
  the shape expected, the task is not known and the level stays.
- The hub's estimate never goes down on its own, so one that rested on a level
  now capped is worked out again from the learner's completed writing sessions.

Reverse does nothing: the column goes, the levels stay.
"""

from django.db import migrations, models

LEVELS = ["", "A1", "A2", "B1", "B2", "C1", "C2"]
WEIGHTS = {
    ("exam_full", True): 3.0,
    ("exam_full", False): 2.0,
    ("exam_short", True): 2.0,
    ("exam_short", False): 1.0,
}
CEILINGS = {1: "B1", 2: "B2"}
THRESHOLDS = [(95, "C2"), (85, "C1"), (75, "B2"), (65, "B1"), (50, "A2"), (30, "A1")]


def _score_level(score, max_score):
    pct = score / max_score * 100
    return next((level for threshold, level in THRESHOLDS if pct >= threshold), "")


def _is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _task_number(drawn, contents):
    """The number of the one task drawn, or None when it is not known."""
    if not isinstance(drawn, list) or len(drawn) != 1 or not isinstance(drawn[0], dict):
        return None
    exercise_id = drawn[0].get("exercise_id")
    content = contents.get(exercise_id) if _is_number(exercise_id) else None
    number = content.get("task_number") if isinstance(content, dict) else None
    return number if _is_number(number) else None


def _cap_single_tasks(ExamSession, ExamExercise, db):
    """Cap the levels; the (user, language) pairs of the sessions changed."""
    contents = dict(
        ExamExercise.objects.using(db).filter(section="EE").values_list("pk", "content")
    )
    changed = set()
    for session in (
        ExamSession.objects.using(db)
        .filter(section="EE", kind="exam_short", completed_at__isnull=False)
        .exclude(cefr_level="")
        .only("pk", "drawn", "cefr_level", "user_id", "language")
    ):
        ceiling = CEILINGS.get(_task_number(session.drawn, contents))
        if ceiling and LEVELS.index(session.cefr_level) > LEVELS.index(ceiling):
            session.cefr_level = ceiling
            session.save(using=db, update_fields=["cefr_level"])
            changed.add((session.user_id, session.language))
    return changed


def _lower_estimate(ExamSession, ExamProgress, db, user_id, language):
    reached = ""
    for kind, level, score, max_score in (
        ExamSession.objects.using(db)
        .filter(
            user_id=user_id,
            language=language,
            section="EE",
            completed_at__isnull=False,
            score__isnull=False,
            max_score__gt=0,
        )
        .values_list("kind", "cefr_level", "score", "max_score")
    ):
        # A practice session's level is the one picked: what it showed is its score.
        shown = level if kind in ("exam_short", "exam_full") else _score_level(score, max_score)
        reached = max(reached, shown, key=LEVELS.index)
    for progress in ExamProgress.objects.using(db).filter(
        user_id=user_id, language=language, section="EE"
    ):
        if LEVELS.index(progress.estimated_cefr_level) > LEVELS.index(reached):
            progress.estimated_cefr_level = reached
            progress.save(using=db, update_fields=["estimated_cefr_level"])


def backfill(apps, schema_editor):
    db = schema_editor.connection.alias
    ExamSession = apps.get_model("exam_prep", "ExamSession")
    ExamExercise = apps.get_model("exam_prep", "ExamExercise")
    ExamProgress = apps.get_model("exam_prep", "ExamProgress")
    for (kind, timed), weight in WEIGHTS.items():
        ExamSession.objects.using(db).filter(kind=kind, timed=timed).update(weight=weight)
    for user_id, language in _cap_single_tasks(ExamSession, ExamExercise, db):
        _lower_estimate(ExamSession, ExamProgress, db, user_id, language)


class Migration(migrations.Migration):
    dependencies = [
        ("exam_prep", "0011_response_grading_queued_at"),
    ]

    operations = [
        migrations.AddField(
            model_name="examsession",
            name="weight",
            field=models.FloatField(default=0.5),
        ),
        migrations.RunPython(backfill, migrations.RunPython.noop),
    ]
