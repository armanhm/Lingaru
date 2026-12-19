"""ExamProgress keeps only the counters the app writes (issue #117)."""

from apps.exam_prep.models import ExamProgress


def test_exam_progress_has_no_unwritten_exercise_counter():
    names = {f.name for f in ExamProgress._meta.get_fields()}
    assert "exercises_completed" not in names
    assert "sessions_completed" in names
