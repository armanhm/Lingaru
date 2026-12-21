"""An exam's wrong reading and listening answers go to the mistake journal in one batch."""

from unittest import mock

import pytest

from apps.core.models import Attempt
from apps.progress.models import MistakeEntry
from apps.progress.services import record_exam_mistakes
from tests.factories import UserFactory

pytestmark = pytest.mark.django_db


def _entries():
    return [
        {"prompt": "Ou va Lea ?", "user_answer": "a la gare", "correct_answer": "au marche"},
        {"prompt": "Quand ?", "user_answer": "", "correct_answer": "lundi"},
    ]


def test_reading_mistakes_go_to_the_journal():
    camille = UserFactory(target_language="fr")
    saved = record_exam_mistakes(camille, "CE", _entries())
    assert len(saved) == 2
    rows = list(MistakeEntry.objects.filter(user=camille).order_by("id"))
    assert [(r.prompt, r.user_answer, r.correct_answer) for r in rows] == [
        ("Ou va Lea ?", "a la gare", "au marche"),
        ("Quand ?", "", "lundi"),
    ]
    assert {r.source for r in rows} == {"exam_reading"}
    assert {r.mistake_type for r in rows} == {"other"}
    assert {r.language for r in rows} == {"fr"}


def test_listening_mistakes_use_the_listening_source():
    camille = UserFactory(target_language="fr")
    record_exam_mistakes(camille, "CO", _entries())
    assert set(MistakeEntry.objects.values_list("source", flat=True)) == {"exam_listening"}


def test_english_learner_keeps_nothing():
    malik = UserFactory(target_language="en")
    assert record_exam_mistakes(malik, "CE", _entries()) == []
    assert not MistakeEntry.objects.exists()


def test_exam_mistakes_record_no_core_attempt():
    camille = UserFactory(target_language="fr")
    record_exam_mistakes(camille, "CE", _entries())
    assert not Attempt.objects.exists()


def test_exam_mistakes_are_one_insert(django_assert_max_num_queries):
    camille = UserFactory(target_language="fr")
    entries = _entries() * 10
    with django_assert_max_num_queries(3):
        record_exam_mistakes(camille, "CO", entries)
    assert MistakeEntry.objects.count() == 20


def test_exam_mistakes_bump_the_chat_context(settings):
    settings.LINGARU_MEMORY_ENABLED = True
    camille = UserFactory(target_language="fr")
    with mock.patch("services.memory.context.bump_context_version") as bump:
        record_exam_mistakes(camille, "CE", _entries())
    assert bump.call_count >= 1
    assert {c.args for c in bump.call_args_list} == {(camille.id,)}


def test_exam_sources_are_journal_choices():
    choices = dict(MistakeEntry.SOURCE_CHOICES)
    assert choices["exam_reading"] == "Exam reading"
    assert choices["exam_listening"] == "Exam listening"
