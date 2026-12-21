from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pytest
from django.db import transaction

from apps.aipool.calls import calls_today, delete_old_calls, record_call
from apps.aipool.models import AICall

pytestmark = pytest.mark.django_db


def _make(job="light", outcome="answered", age=timedelta(0)):
    row = AICall.objects.create(job=job, priority="normal", model_id="m", outcome=outcome)
    AICall.objects.filter(pk=row.pk).update(created_at=datetime.now(timezone.utc) - age)


def test_record_call_saves_a_row():
    record_call(
        job="light",
        priority="normal",
        model_id="gemini-x",
        outcome="answered",
        input_tokens=10,
        output_tokens=5,
        duration_ms=300,
    )
    row = AICall.objects.get()
    assert (row.job, row.priority, row.model_id, row.outcome) == (
        "light",
        "normal",
        "gemini-x",
        "answered",
    )
    assert (row.input_tokens, row.output_tokens, row.duration_ms) == (10, 5, 300)
    names = {f.name for f in AICall._meta.get_fields()}
    assert not names & {"prompt", "reply", "text", "response", "content"}


def test_record_call_never_raises():
    with patch.object(AICall.objects, "create", side_effect=RuntimeError("db down")):
        assert record_call(job="light", priority="normal", model_id="m", outcome="error") is None


def test_delete_old_calls():
    _make(age=timedelta(days=31))
    _make(age=timedelta(days=29))
    assert delete_old_calls() == 1
    assert AICall.objects.count() == 1


def test_calls_today():
    now = datetime.now(timezone.utc)
    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    _make(outcome="answered")
    _make(outcome="answered")
    _make(outcome="quota")
    row = AICall.objects.create(job="light", priority="normal", model_id="m", outcome="error")
    AICall.objects.filter(pk=row.pk).update(created_at=start - timedelta(seconds=1))
    assert calls_today(start + timedelta(hours=12)) == {"light": {"answered": 2, "quota": 1}}


def test_record_call_failure_keeps_outer_transaction_usable():
    with transaction.atomic():
        record_call(job="light", priority="normal", model_id="m", outcome=None)
        assert AICall.objects.count() == 0


def test_record_call_clamps_long_values():
    record_call(job="j" * 40, priority="p" * 40, model_id="m" * 100, outcome="answered")
    row = AICall.objects.get()
    assert (len(row.job), len(row.priority), len(row.model_id)) == (16, 16, 64)
