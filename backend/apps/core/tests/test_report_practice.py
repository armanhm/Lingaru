from datetime import datetime, timedelta
from datetime import timezone as dt_tz

import pytest
from django.contrib.auth import get_user_model

from apps.core.attempts import new_ref, record_attempt
from apps.core.report.bands import level_band
from apps.core.report.build import build_report

User = get_user_model()
NOW = datetime(2026, 12, 2, 12, 0, tzinfo=dt_tz.utc)


def _user(name="pr"):
    return User.objects.create_user(
        username=name,
        email=f"{name}@example.com",
        password="pw12345!x",
        target_language="fr",
        timezone="Europe/Paris",
        tcf_target_nclc=7,
    )


@pytest.fixture
def user(db):
    return _user()


def _answers(user, source, n, level="B1", days=1):
    skill = "writing" if source == "core_write" else "speaking"
    for i in range(n):
        record_attempt(
            user,
            source=source,
            source_ref=new_ref("t"),
            skill=skill,
            is_correct=True,
            level=level,
            created_at=NOW - timedelta(days=days, minutes=i),
        )


def _section(report, skill):
    return next(s for s in report["sections"] if s["skill"] == skill)


def test_level_band_rules():
    assert level_band(["A1", "A2", "B1", "B2"]) == {"band": None, "answers": 4}
    assert level_band(["A2", "B1", "B1", "B2", "C1"]) == {"band": "B1", "answers": 5}
    assert level_band(["C1", "A2", "B2", "B1", "B1"]) == {"band": "B1", "answers": 5}
    assert level_band(["A2", "B1", "B2", "C1", "C2"]) == {"band": "B2", "answers": 5}
    assert level_band(["A2", "B1", "B2", "C1", "C2", "C2"])["band"] == "B2"


def test_report_writing_daily(user):
    _answers(user, "core_write", 5)
    section = _section(build_report(user, NOW), "writing")
    assert section["daily"] == {"band": "B1", "answers": 5, "practised": True}
    assert section["status"] == "not_enough"


def test_report_speaking_not_enough(user):
    _answers(user, "core_speak", 2)
    daily = _section(build_report(user, NOW), "speaking")["daily"]
    assert daily == {"band": None, "answers": 2, "practised": True}


def test_no_answers_not_practised(user):
    daily = _section(build_report(user, NOW), "writing")["daily"]
    assert daily == {"band": None, "answers": 0, "practised": False}


def test_old_attempts_ignored(user):
    _answers(user, "core_write", 5, days=61)
    daily = _section(build_report(user, NOW), "writing")["daily"]
    assert daily["answers"] == 0 and daily["practised"] is False


def test_other_learner_ignored(user):
    _answers(_user("other"), "core_write", 5)
    daily = _section(build_report(user, NOW), "writing")["daily"]
    assert daily["answers"] == 0


def test_per_point_attempts_not_counted(user):
    for i in range(5):
        record_attempt(
            user,
            source="core_write",
            source_ref=new_ref("t"),
            skill="structures",
            is_correct=True,
            created_at=NOW - timedelta(days=1, minutes=i),
        )
    assert _section(build_report(user, NOW), "writing")["daily"]["answers"] == 0
