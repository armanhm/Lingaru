"""The learner context is cached per user for 60 seconds (#87).

A note or a mistake bumps the user's context version, so it shows on the very
next turn; the profile line is rebuilt on every call, so a profile change does
too. Activity counts (lessons, mock exams, reviews, grammar) may be up to a
minute old.
"""

from unittest import mock

import pytest
from django.contrib.auth import get_user_model

from apps.memory.models import MemoryNote
from apps.progress.models import MistakeEntry
from services.memory.context import CONTEXT_CACHE_SECONDS, assemble_user_context

User = get_user_model()

# One query per source: notes (all kinds at once), grammar topics, lessons, mock exams,
# review awards. For a learner of English also mistakes: the French tutor gets the points
# themselves instead, from the chat engine (#127).
COLD_QUERIES = 5


@pytest.fixture(autouse=True)
def memory_on(settings):
    """Note and mistake writes bump the version only while memory is on."""
    settings.LINGARU_MEMORY_ENABLED = True


@pytest.fixture
def learner(db):
    user = User.objects.create_user(
        username="cached", email="cached@x.com", password="x", target_level="B1"
    )
    for category, content in (
        ("goal", "Pass the TCF in June"),
        ("preference", "Short examples"),
        ("weakness", "Confuses depuis and pendant"),
        ("background", "Speaks Spanish"),
    ):
        MemoryNote.objects.create(user=user, content=content, category=category)
    _mistake(user, "gender")
    return user


@pytest.fixture
def learner_of_english(learner):
    learner.target_language = "en"
    learner.save(update_fields=["target_language"])
    MemoryNote.objects.filter(user=learner).update(language="en")
    MistakeEntry.objects.filter(user=learner).update(language="en")
    return learner


def _mistake(user, kind):
    return MistakeEntry.objects.create(
        user=user,
        language=user.target_language,
        user_answer="b",
        correct_answer="a",
        mistake_type=kind,
    )


def test_the_cache_lasts_sixty_seconds():
    assert CONTEXT_CACHE_SECONDS == 60


@pytest.mark.django_db
def test_a_cold_call_queries_each_source_once_and_a_warm_call_none(
    learner, django_assert_num_queries
):
    with django_assert_num_queries(COLD_QUERIES):
        cold = assemble_user_context(learner)
    with django_assert_num_queries(0):
        warm = assemble_user_context(learner)

    assert warm == cold
    for fact in ("Pass the TCF in June", "Short examples", "Speaks Spanish"):
        assert fact in cold
    assert "Recent mistakes" not in cold and "gender" not in cold


@pytest.mark.django_db
def test_a_learner_of_english_has_their_mistakes_counted(
    learner_of_english, django_assert_num_queries
):
    with django_assert_num_queries(COLD_QUERIES + 1):
        cold = assemble_user_context(learner_of_english)
    with django_assert_num_queries(0):
        assert assemble_user_context(learner_of_english) == cold

    for fact in ("Pass the TCF in June", "Short examples", "Speaks Spanish", "gender (1x)"):
        assert fact in cold


@pytest.mark.django_db
def test_a_new_note_shows_on_the_next_turn(learner):
    assemble_user_context(learner)

    MemoryNote.objects.create(user=learner, content="Moving to Lyon", category="background")

    assert "Moving to Lyon" in assemble_user_context(learner)


@pytest.mark.django_db
def test_an_edited_or_removed_note_shows_on_the_next_turn(learner):
    note = MemoryNote.objects.get(user=learner, category="goal")
    assemble_user_context(learner)

    note.content = "Pass the DELF in May"
    note.save()
    out = assemble_user_context(learner)
    assert "Pass the DELF in May" in out and "TCF" not in out

    note.is_active = False
    note.save(update_fields=["is_active", "updated_at"])
    assert "DELF" not in assemble_user_context(learner)

    MemoryNote.objects.filter(user=learner, category="preference").delete()
    assert "Short examples" not in assemble_user_context(learner)


@pytest.mark.django_db
def test_a_new_mistake_shows_on_the_next_turn(learner_of_english):
    assemble_user_context(learner_of_english)

    _mistake(learner_of_english, "agreement")

    assert "agreement (1x)" in assemble_user_context(learner_of_english)


@pytest.mark.django_db
def test_another_learners_note_keeps_this_learners_cache(learner, django_assert_num_queries):
    other = User.objects.create_user(username="other", email="o@x.com", password="x")
    assemble_user_context(learner)

    MemoryNote.objects.create(user=other, content="Not mine", category="goal")

    with django_assert_num_queries(0):
        assemble_user_context(learner)


@pytest.mark.django_db
def test_a_profile_change_shows_on_the_next_turn(learner, django_assert_num_queries):
    assemble_user_context(learner)

    learner.target_level = "C1"
    with django_assert_num_queries(0):
        out = assemble_user_context(learner)

    assert "C1 target" in out


@pytest.mark.django_db
def test_a_language_switch_reads_the_other_languages_context(learner):
    MemoryNote.objects.create(
        user=learner, content="Business English", category="goal", language="en"
    )
    assert "Business English" not in assemble_user_context(learner)

    learner.target_language = "en"
    out = assemble_user_context(learner)

    assert "Business English" in out and "Pass the TCF in June" not in out


@pytest.mark.django_db
def test_a_cache_outage_still_builds_the_context(learner):
    broken = mock.Mock()
    broken.get_many.side_effect = ConnectionError("cache down")
    broken.set.side_effect = ConnectionError("cache down")
    broken.add.side_effect = ConnectionError("cache down")

    with mock.patch("services.memory.context.cache", broken):
        out = assemble_user_context(learner)

    assert "Pass the TCF in June" in out


@pytest.mark.django_db
def test_a_block_built_before_the_note_commits_is_dropped_on_commit(
    learner, django_capture_on_commit_callbacks
):
    """A turn that reads between the note's write and its commit must not keep its block."""
    with django_capture_on_commit_callbacks(execute=True):
        MemoryNote.objects.create(user=learner, content="Night owl", category="preference")
        # A turn that cached a block before the commit (a stand-in for a reader that
        # could not see the note yet).
        with mock.patch("services.memory.context._load_notes", return_value={}):
            assert "Night owl" not in assemble_user_context(learner)

    assert "Night owl" in assemble_user_context(learner)
