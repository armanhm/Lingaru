"""Tests for assemble_user_context.

Strategy: build a user with realistic signal in every relevant table,
call the assembler, assert the output contains the expected substrings.
We don't pin the exact format string -- only that each section's facts
are present. Then test the defensive paths: brand-new user, individual
section failures.
"""

from unittest import mock

import pytest
from django.contrib.auth import get_user_model

from apps.memory.models import MemoryNote
from services.memory.context import assemble_user_context

User = get_user_model()


@pytest.mark.django_db
def test_brand_new_user_returns_empty_string():
    user = User.objects.create_user(username="newbie", email="n@x.com", password="x")
    # Clear model defaults so _fetch_identity finds no signal.
    user.target_level = ""
    user.native_language = ""
    user.daily_goal_minutes = 0
    user.save()
    assert assemble_user_context(user) == ""


@pytest.mark.django_db
def test_identity_only_user_includes_profile_block():
    user = User.objects.create_user(
        username="ident",
        email="i@x.com",
        password="x",
        target_level="B2",
        proficiency_level="advanced",
        native_language="en",
        daily_goal_minutes=15,
    )
    out = assemble_user_context(user)
    assert "B2" in out
    assert "advanced" in out
    assert "en" in out


@pytest.mark.django_db
def test_goal_notes_appear_under_goals_heading():
    user = User.objects.create_user(username="goalie", email="g@x.com", password="x")
    MemoryNote.objects.create(user=user, content="TCF on June 15", category="goal")
    MemoryNote.objects.create(user=user, content="Pass C1 by end of year", category="goal")
    # An inactive goal note should NOT appear
    MemoryNote.objects.create(user=user, content="old goal", category="goal", is_active=False)

    out = assemble_user_context(user)
    assert "TCF on June 15" in out
    assert "Pass C1 by end of year" in out
    assert "old goal" not in out
    assert "Goals" in out


@pytest.mark.django_db
def test_preference_weakness_background_notes_grouped():
    user = User.objects.create_user(username="prefuser", email="p@x.com", password="x")
    MemoryNote.objects.create(user=user, content="Explain in English first", category="preference")
    MemoryNote.objects.create(user=user, content="Confuse depuis/pendant", category="weakness")
    MemoryNote.objects.create(user=user, content="10 years of Spanish", category="background")

    out = assemble_user_context(user)
    assert "Explain in English first" in out
    assert "Confuse depuis/pendant" in out
    assert "10 years of Spanish" in out


@pytest.mark.django_db
def test_failure_in_one_section_skips_that_section_but_returns_others():
    """If pulling mistakes raises, we should still get identity + notes."""
    user = User.objects.create_user(
        username="resilient",
        email="r@x.com",
        password="x",
        target_level="B1",
    )
    MemoryNote.objects.create(user=user, content="watch French news daily", category="goal")

    # Mock the mistakes section to raise.
    with mock.patch(
        "services.memory.context._fetch_recent_mistakes",
        side_effect=RuntimeError("table missing"),
    ):
        out = assemble_user_context(user)

    assert "B1" in out
    assert "watch French news daily" in out
    # No exception escaped.


@pytest.mark.django_db
def test_total_failure_returns_empty_string():
    """If something blows up at the outer level (e.g. user is None
    somehow, or the User row is mid-deletion), return '' rather than raise."""
    out = assemble_user_context(None)
    assert out == ""


@pytest.mark.django_db
def test_inactive_notes_excluded_for_all_categories():
    user = User.objects.create_user(username="inactive_user", email="ia@x.com", password="x")
    for cat in ("goal", "preference", "background", "weakness", "other"):
        MemoryNote.objects.create(
            user=user, content=f"inactive {cat}", category=cat, is_active=False
        )

    out = assemble_user_context(user)
    for cat in ("goal", "preference", "background", "weakness", "other"):
        assert f"inactive {cat}" not in out


@pytest.mark.django_db
def test_each_note_category_keeps_its_newest_notes_oldest_first():
    """#79: a learner with many notes sends a bounded block, the newest notes of each kind."""
    from services.memory.context import MAX_NOTES_PER_CATEGORY

    user = User.objects.create_user(username="notesy", email="ns@x.com", password="x")
    for i in range(MAX_NOTES_PER_CATEGORY + 5):
        MemoryNote.objects.create(user=user, content=f"goal note {i:02d}", category="goal")
        MemoryNote.objects.create(user=user, content=f"pref note {i:02d}", category="preference")

    out = assemble_user_context(user)

    for kind in ("goal", "pref"):
        assert f"{kind} note 04" not in out
        assert f"{kind} note 05" in out
        last = MAX_NOTES_PER_CATEGORY + 4
        assert f"{kind} note {last:02d}" in out
        assert out.index(f"{kind} note 05") < out.index(f"{kind} note {last:02d}")


def _reviewed(card, days_ago):
    """Record a review of `card` `days_ago` days back, the way the review view does (#87)."""
    from datetime import timedelta

    from django.utils import timezone

    from apps.gamification.models import XPTransaction
    from apps.progress.services import SRS_REVIEW_ACTIVITY, srs_review_source_id

    when = timezone.now() - timedelta(days=days_ago)
    txn = XPTransaction.objects.create(
        user=card.user,
        activity_type=SRS_REVIEW_ACTIVITY,
        xp_amount=10,
        source_id=srs_review_source_id(card.id, when.date()),
    )
    XPTransaction.objects.filter(pk=txn.pk).update(created_at=when)


@pytest.mark.django_db
def test_this_week_counts_the_card_reviews_done_in_the_last_seven_days():
    """#87: a card reviewed long ago whose next review is still ahead is not a review this week."""
    from datetime import timedelta

    from django.utils import timezone

    from apps.progress.models import SRSCard

    user = User.objects.create_user(username="reviewer", email="rv@x.com", password="x")
    later = timezone.now() + timedelta(days=30)
    today_and_before = SRSCard.objects.create(
        user=user, word="chat", language="fr", last_quality=4, next_review_at=later
    )
    last_month = SRSCard.objects.create(
        user=user, word="chien", language="fr", last_quality=5, next_review_at=later
    )
    SRSCard.objects.create(user=user, word="oiseau", language="fr", last_quality=3)
    _reviewed(today_and_before, 0)
    _reviewed(today_and_before, 3)
    _reviewed(last_month, 10)

    out = assemble_user_context(user)

    assert "2 SRS reviews" in out


@pytest.mark.django_db
def test_this_week_skips_srs_when_nothing_was_reviewed():
    from datetime import timedelta

    from django.utils import timezone

    from apps.progress.models import SRSCard

    user = User.objects.create_user(username="idle", email="idle@x.com", password="x")
    card = SRSCard.objects.create(
        user=user,
        word="chat",
        language="fr",
        last_quality=4,
        next_review_at=timezone.now() + timedelta(days=3),
    )
    _reviewed(card, 8)

    assert "SRS" not in assemble_user_context(user)
