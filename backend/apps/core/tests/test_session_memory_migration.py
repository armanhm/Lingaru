"""Migration 0019: the points a session asked about go on with the memory model."""

from datetime import date, datetime, timedelta, timezone
from importlib import import_module
from pathlib import Path

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from apps.core.attempts import record_attempt
from apps.core.learner.state import rebuild_learner_state
from apps.core.models import LearnerPointState, MapPoint
from apps.progress.scheduling import from_sm2
from tests.factories import UserFactory

NOW = datetime(2026, 3, 10, 1, 0, tzinfo=timezone.utc)
DAY = timedelta(days=1)
BEFORE = [("core", "0017_daily_session_daily_pick")]
AFTER = [("core", "0019_convert_session_points")]
MODULE = "apps.core.migrations.0019_convert_session_points"
KEPT = ("due_at", "attempts", "strength", "repetitions", "ease", "interval_days")


def _migrate(target):
    executor = MigrationExecutor(connection)
    executor.loader.build_graph()
    executor.migrate(target)
    return executor.loader.project_state(target).apps


def _history(old_apps, user, points):
    """What the app of before wrote: the answers, and the states by its rule."""
    Attempt = old_apps.get_model("core", "Attempt")
    State = old_apps.get_model("core", "LearnerPointState")

    def answers(key, source, days, ease_and_steps):
        ease, steps = ease_and_steps
        for n, day in enumerate(days):
            attempt = Attempt.objects.create(
                user_id=user.pk,
                source=source,
                source_ref=f"{key}{n}",
                skill="structures",
                is_correct=True,
                created_at=NOW + day * DAY,
            )
            attempt.points.add(points[key].pk)
        last = NOW + days[-1] * DAY
        State.objects.create(
            user_id=user.pk,
            point_id=points[key].pk,
            attempts=len(days),
            correct=len(days),
            strength=1 - 0.5 * 0.7 ** len(days),
            last_practised_at=last,
            due_at=last + steps * DAY,
            repetitions=len(days),
            ease=ease,
            interval_days=steps,
        )

    answers("mot", "core_session", [0, 1, 7], (2.5, 15))
    answers("piège", "core_review", [0], (2.5, 1))
    answers("règle", "core_session", [0, 1], (2.5, 6))
    answers("ailleurs", "quiz", [0, 1], (2.5, 6))


def _values(state):
    return [getattr(state, name) for name in KEPT]


@pytest.mark.django_db(transaction=True)
def test_practised_points_go_forward_back_and_forward_again():
    old_apps = _migrate(BEFORE)
    try:
        user = UserFactory(username="camille", timezone="Europe/Paris")
        kinds = {"mot": "word", "piège": "trap", "règle": "grammar", "ailleurs": "word"}
        points = {
            slug: MapPoint.objects.create(kind=kind, key=f"{kind}:{slug}", label_fr=slug)
            for slug, kind in kinds.items()
        }
        _history(old_apps, user, points)
        _migrate(AFTER)

        def rows():
            states = LearnerPointState.objects.select_related("point")
            return {s.point.label_fr: s for s in states}

        def memories():
            return {k: (s.stability, s.difficulty, s.memory_day) for k, s in rows().items()}

        def others():
            return {
                k: [round(v, 9) if isinstance(v, float) else v for v in _values(s)]
                for k, s in rows().items()
            }

        first, kept = memories(), others()
        # 01:00 in UTC is 02:00 in Paris: still the session day before.
        assert first["mot"] == (*from_sm2(15, 2.5), date(2026, 3, 16))
        assert first["piège"] == (*from_sm2(1, 2.5), date(2026, 3, 9))
        assert first["règle"] == first["ailleurs"] == (None, None, None)
        assert rows()["mot"].due_at == NOW + 22 * DAY

        # A second run changes nothing, also for a point that has moved on.
        _convert_again()
        assert memories() == first
        _migrate(BEFORE)
        _migrate(AFTER)
        assert memories() == first
        assert others() == kept

        # A rebuild knows where the model began, before and after new answers.
        rebuild_learner_state(user)
        assert memories() == first
        assert others() == kept
        now = datetime.now(timezone.utc)
        for n, source in enumerate(["quiz", "core_session"]):
            record_attempt(
                user,
                source=source,
                source_ref=f"new{n}",
                skill="structures",
                is_correct=True,
                points=[points["mot"]],
                created_at=now + n * DAY,
            )
        live = memories()
        assert live["mot"][0] > 15
        _convert_again()
        rebuild_learner_state(user)
        assert memories() == live
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())


def test_the_migration_does_not_depend_on_code_that_can_change():
    assert "from apps" not in Path(import_module(MODULE).__file__).read_text()


def _convert_again():
    from django.apps import apps

    import_module(MODULE).convert(apps, connection.schema_editor())
