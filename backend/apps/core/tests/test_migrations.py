from datetime import date

import pytest
from django.contrib.auth import get_user_model
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

BEFORE = [("core", "0005_learner_state")]
AFTER = [("core", "0006_settle_existing_sessions")]


def _migrate(targets):
    executor = MigrationExecutor(connection)
    executor.loader.build_graph()
    executor.migrate(targets)
    return executor.loader.project_state(targets).apps


@pytest.mark.django_db(transaction=True)
def test_existing_sessions_are_marked_settled():
    old_apps = _migrate(BEFORE)
    Session = old_apps.get_model("core", "DailySession")
    user = get_user_model().objects.create_user(username="old", email="old@example.com")
    ids = [
        Session.objects.create(user_id=user.pk, date=date(2026, 11, day), status="fallback").pk
        for day in (28, 29, 30)
    ]
    assert Session.objects.filter(pk__in=ids, settled=False).count() == 3

    try:
        new_apps = _migrate(AFTER)
        NewSession = new_apps.get_model("core", "DailySession")
        assert NewSession.objects.filter(pk__in=ids, settled=True).count() == 3

        # The reverse changes nothing.
        old_apps = _migrate(BEFORE)
        OldSession = old_apps.get_model("core", "DailySession")
        assert OldSession.objects.filter(pk__in=ids, settled=True).count() == 3
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())
