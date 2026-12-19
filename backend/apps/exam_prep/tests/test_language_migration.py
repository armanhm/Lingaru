"""Migrations 0006 and 0007 give existing exam rows their language, and reverse (issue #90)."""

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.utils import timezone

from tests.factories import UserFactory

BEFORE = [("exam_prep", "0005_remove_examprogress_exercises_completed")]
AFTER = [("exam_prep", "0007_backfill_exam_language")]


def _migrate(targets):
    executor = MigrationExecutor(connection)
    executor.loader.build_graph()
    executor.migrate(targets)
    return executor.loader.project_state(targets).apps


@pytest.mark.django_db(transaction=True)
def test_backfill_maps_existing_rows_and_reverse_merges_them():
    fr_learner = UserFactory(target_language="fr")
    en_learner = UserFactory(target_language="en")
    # Learns English now, but practised the French reading section before switching.
    switched = UserFactory(target_language="en")
    try:
        old = _migrate(BEFORE)
        Exercise = old.get_model("exam_prep", "ExamExercise")
        Session = old.get_model("exam_prep", "ExamSession")
        Response = old.get_model("exam_prep", "ExamResponse")
        Progress = old.get_model("exam_prep", "ExamProgress")

        def exercise(language):
            return Exercise.objects.create(
                section="CE", cefr_level="B1", title="t", content={}, language=language
            )

        def session(user, section, answered_in=None, completed=False):
            row = Session.objects.create(
                user_id=user.pk,
                section=section,
                cefr_level="B1",
                completed_at=timezone.now() if completed else None,
            )
            if answered_in:
                Response.objects.create(
                    session=row, exercise=exercise(answered_in), user_answer="a"
                )
            return row.pk

        answered_en = session(en_learner, "CE", answered_in="en")
        unanswered_en = session(en_learner, "CO")
        answered_fr_by_switched = session(switched, "CE", answered_in="fr", completed=True)
        unanswered_fr = session(fr_learner, "EE")
        progress_switched = Progress.objects.create(
            user_id=switched.pk, section="CE", best_score_pct=50, sessions_completed=3
        ).pk
        progress_en = Progress.objects.create(user_id=en_learner.pk, section="CO").pk
        progress_fr = Progress.objects.create(user_id=fr_learner.pk, section="CE").pk

        new = _migrate(AFTER)
        Session = new.get_model("exam_prep", "ExamSession")
        Progress = new.get_model("exam_prep", "ExamProgress")
        languages = dict(Session.objects.values_list("pk", "language"))
        assert languages == {
            answered_en: "en",
            unanswered_en: "en",
            answered_fr_by_switched: "fr",
            unanswered_fr: "fr",
        }
        languages = dict(Progress.objects.values_list("pk", "language"))
        assert languages == {progress_switched: "fr", progress_en: "en", progress_fr: "fr"}

        # After the switch, the learner builds English progress in the same section.
        Progress.objects.create(
            user_id=switched.pk,
            section="CE",
            language="en",
            best_score_pct=90,
            sessions_completed=2,
            estimated_cefr_level="B2",
        )

        old = _migrate(BEFORE)
        Progress = old.get_model("exam_prep", "ExamProgress")
        merged = Progress.objects.get(user_id=switched.pk, section="CE")
        assert (merged.sessions_completed, merged.best_score_pct) == (5, 90)
        assert merged.estimated_cefr_level == "B2"
        assert Progress.objects.count() == 3
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())
