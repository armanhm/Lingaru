from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone

from apps.core.attempts import new_ref, record_attempt
from apps.core.models import Attempt, LearnerPointState, MapPoint
from apps.core.practice.chat_recording import (
    mistake_type_for,
    record_chat_corrections,
    undo_chat_correction,
)
from apps.core.report.build import _daily_answers, build_report
from apps.progress.models import MistakeEntry

User = get_user_model()

# Marks as mark_chat_message returns them.
FIX_ACCORD = {
    "original": "beau",
    "corrected": "belle",
    "reason": "Maison est féminin : belle.",
    "point": "grammar:accord",
}
FIX_NO_POINT = {
    "original": "je achète",
    "corrected": "j'achète",
    "reason": "Devant une voyelle, je devient j'.",
    "point": None,
}


@pytest.fixture
def lucie(db):
    return User.objects.create_user(
        username="lucie_test",
        email="lucie_test@example.com",
        password="pw12345!x",
        target_language="fr",
    )


@pytest.fixture
def lea(db):
    return User.objects.create_user(
        username="lea_test",
        email="lea_test@example.com",
        password="pw12345!x",
        target_language="en",
    )


@pytest.fixture
def accord(db):
    return MapPoint.objects.create(
        kind="grammar", key="grammar:accord", label_fr="l'accord de l'adjectif", cefr_level="A2"
    )


def test_core_chat_is_a_source_that_fits_the_field():
    field = Attempt._meta.get_field("source")
    assert ("core_chat", "Chat correction") in Attempt.SOURCE_CHOICES
    assert len("core_chat") <= field.max_length


@pytest.mark.parametrize(
    "key,kind",
    [
        ("grammar:passe-compose-avoir", "conjugation"),
        ("grammar:imparfait", "conjugation"),
        ("grammar:subjunctive-present", "conjugation"),
        ("trap:st-no-preposition", "preposition"),
        ("grammar:definite-articles", "other"),
        (None, "other"),
    ],
)
def test_mistake_type_for(key, kind):
    assert mistake_type_for(key) == kind


def test_each_correction_is_a_journal_entry_and_a_wrong_attempt_on_its_point(lucie, accord):
    stored = record_chat_corrections(lucie, 41, [FIX_ACCORD, FIX_NO_POINT])
    assert [MistakeEntry.objects.get(pk=s["mistake_id"]).correct_answer for s in stored] == [
        "belle",
        "j'achète",
    ]
    assert all(MistakeEntry.objects.get(pk=s["mistake_id"]).question is None for s in stored)
    attempt = Attempt.objects.get(source="core_chat")
    assert attempt.source_ref == f"chat:41:{stored[0]['id']}"
    assert attempt.is_correct is False and attempt.score is None and attempt.skill == "structures"
    assert list(attempt.points.all()) == [accord]
    assert LearnerPointState.objects.get(user=lucie, point=accord).mistake_weight > 0


def test_each_stored_item_keeps_the_mark_and_its_ids(lucie, accord):
    stored = record_chat_corrections(lucie, 41, [FIX_ACCORD])
    assert set(stored[0]) == {"id", "original", "corrected", "reason", "point", "mistake_id"}
    assert stored[0]["point"] == "grammar:accord" and len(stored[0]["id"]) == 8


def test_a_point_that_is_not_on_the_map_makes_no_attempt(lucie):
    record_chat_corrections(lucie, 43, [{**FIX_ACCORD, "point": "grammar:unknown"}])
    assert MistakeEntry.objects.filter(user=lucie).count() == 1
    assert not Attempt.objects.filter(user=lucie).exists()


def test_a_learner_of_english_gets_journal_entries_only(lea, accord):
    record_chat_corrections(lea, 42, [FIX_ACCORD])
    assert MistakeEntry.objects.filter(user=lea).count() == 1
    assert not Attempt.objects.filter(user=lea).exists()


def test_undo_deletes_the_attempt_and_entry_and_rebuilds_the_state(lucie, accord):
    stored = record_chat_corrections(lucie, 41, [FIX_ACCORD])
    undo_chat_correction(lucie, 41, stored[0])
    assert not Attempt.objects.filter(source="core_chat").exists()
    assert not MistakeEntry.objects.filter(pk=stored[0]["mistake_id"]).exists()
    assert not LearnerPointState.objects.filter(user=lucie, point=accord).exists()


def test_undo_leaves_the_other_corrections_alone(lucie, accord):
    stored = record_chat_corrections(lucie, 41, [FIX_ACCORD, {**FIX_ACCORD, "original": "grand"}])
    undo_chat_correction(lucie, 41, stored[0])
    assert Attempt.objects.get(source="core_chat").source_ref == f"chat:41:{stored[1]['id']}"
    assert MistakeEntry.objects.filter(pk=stored[1]["mistake_id"]).exists()
    assert LearnerPointState.objects.get(user=lucie, point=accord).attempts == 1


def test_undo_never_touches_another_learners_rows(lucie, accord):
    stored = record_chat_corrections(lucie, 41, [FIX_ACCORD])
    hugo = User.objects.create_user(
        username="hugo_test", email="hugo_test@example.com", password="pw12345!x"
    )
    undo_chat_correction(hugo, 41, stored[0])
    assert Attempt.objects.filter(source="core_chat").exists()
    assert MistakeEntry.objects.filter(pk=stored[0]["mistake_id"]).exists()


def test_chat_attempts_never_count_in_the_skill_bands(lucie, accord):
    a = Attempt.objects.create(
        user=lucie, source="core_chat", source_ref="chat:1:x", skill="reading", is_correct=False
    )
    a.points.add(accord)
    assert _daily_answers(lucie, timezone.now() - timedelta(days=1))["reading"] == []


def test_chat_attempts_change_no_report_figure_but_the_points(lucie, accord):
    lucie.tcf_target_nclc = 7
    lucie.save(update_fields=["tcf_target_nclc"])
    fixed_at = timezone.now() - timedelta(days=14)
    for ok, hours in ((False, 1), (True, 0)):
        record_attempt(
            lucie,
            source="lesson_quiz",
            source_ref=new_ref("t"),
            skill="reading",
            is_correct=ok,
            points=[accord],
            created_at=fixed_at - timedelta(hours=hours),
        )
    before = build_report(lucie)
    for i in range(12):
        record_attempt(
            lucie,
            source="core_chat",
            source_ref=f"chat:1:{i}",
            skill="reading" if i % 2 else "structures",
            is_correct=False,
            points=[accord],
        )
    after = build_report(lucie)
    assert {k: v for k, v in after.items() if k != "points"} == {
        k: v for k, v in before.items() if k != "points"
    }
    assert LearnerPointState.objects.get(user=lucie, point=accord).attempts == 14
