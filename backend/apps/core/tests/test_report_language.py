"""The report's exam bands read only exam sessions in the learner's language (#90 follow-up)."""

from datetime import datetime, timedelta
from datetime import timezone as dt_tz

import pytest

from apps.core.report.build import build_report
from apps.exam_prep.models import ExamSession
from tests.factories import UserFactory

NOW = datetime(2026, 12, 2, 12, 0, tzinfo=dt_tz.utc)


def _session(user, language, level):
    return ExamSession.objects.create(
        user=user,
        section="CO",
        cefr_level=level,
        completed_at=NOW - timedelta(days=3),
        score=8,
        max_score=10,
        language=language,
    )


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", [("fr", "en"), ("en", "fr")])
def test_report_exam_band_counts_only_sessions_in_the_learners_language(learner, other):
    user = UserFactory(target_language=learner, tcf_target_nclc=7)
    # Eight practice tests confirm a level.
    for _ in range(8):
        _session(user, learner, "B2")
        _session(user, other, "C1")

    listening = next(s for s in build_report(user, NOW)["sections"] if s["skill"] == "listening")

    assert listening["exam"]["tests"] == 8
    assert listening["exam"]["band"] == "B2"
