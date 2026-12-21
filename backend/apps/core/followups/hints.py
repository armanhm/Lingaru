"""Whether a learner asked for a hint on a question before answering it."""

from django.db.models import Q

from apps.core.models import FollowUp


def hint_given(user, *, daily_session=None, review_session=None, item_id: str) -> bool:
    """True when a hint follow-up on this question is done, or still in flight and not stale.

    A failed or stale one gave no help. A follow-up on the session text (empty item_id)
    is never a hint on a question.
    """
    if not item_id:
        return False
    # Imported here: limits imports the session builder, which imports this file.
    from apps.core.followups.limits import stale_cutoff

    live = Q(status__in=["pending", "running"], created_at__gt=stale_cutoff())
    return (
        FollowUp.objects.filter(
            user=user,
            daily_session=daily_session,
            review_session=review_session,
            item_id=item_id,
            hint=True,
        )
        .filter(Q(status="done") | live)
        .exists()
    )
