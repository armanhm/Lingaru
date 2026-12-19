"""Note and mistake writes bump the learner's context version (#87), but not
when memory is off or when the learner's account is being deleted."""

from unittest import mock

import pytest
from django.contrib.auth import get_user_model

from apps.memory.models import MemoryNote
from apps.progress.models import MistakeEntry

User = get_user_model()


@pytest.fixture
def memory_on(settings):
    settings.LINGARU_MEMORY_ENABLED = True


@pytest.fixture
def bump():
    with mock.patch("apps.memory.signals.bump_context_version") as bump:
        yield bump


def _mistake(user):
    return MistakeEntry.objects.create(
        user=user, language="fr", user_answer="b", correct_answer="a", mistake_type="gender"
    )


@pytest.mark.django_db
def test_note_and_mistake_writes_bump_the_version(memory_on, bump, user):
    note = MemoryNote.objects.create(user=user, content="Night owl", category="preference")
    mistake = _mistake(user)
    note.delete()
    mistake.delete()

    assert bump.call_count == 4
    assert {call.args for call in bump.call_args_list} == {(user.id,)}


@pytest.mark.django_db
def test_no_bump_while_memory_is_off(settings, bump, user):
    settings.LINGARU_MEMORY_ENABLED = False

    MemoryNote.objects.create(user=user, content="Night owl", category="preference")
    _mistake(user)

    bump.assert_not_called()


@pytest.mark.django_db
def test_deleting_an_account_does_not_bump_per_row(memory_on, user):
    for i in range(3):
        MemoryNote.objects.create(user=user, content=f"note {i}", category="goal")
        _mistake(user)

    with mock.patch("apps.memory.signals.bump_context_version") as bump:
        user.delete()

    bump.assert_not_called()
    assert not MemoryNote.objects.exists() and not MistakeEntry.objects.exists()


@pytest.mark.django_db
def test_deleting_accounts_in_bulk_does_not_bump_per_row(memory_on, user):
    MemoryNote.objects.create(user=user, content="note", category="goal")
    _mistake(user)

    with mock.patch("apps.memory.signals.bump_context_version") as bump:
        User.objects.filter(pk=user.pk).delete()

    bump.assert_not_called()
