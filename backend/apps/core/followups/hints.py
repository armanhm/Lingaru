"""Whether a learner asked for a hint on a question before answering it."""

from apps.core.models import FollowUp


def hint_given(user, *, daily_session=None, review_session=None, item_id: str) -> bool:
    """True when a hint follow-up on this question exists and has not failed.

    A follow-up on the session text (empty item_id) is never a hint on a question.
    """
    if not item_id:
        return False
    return (
        FollowUp.objects.filter(
            user=user,
            daily_session=daily_session,
            review_session=review_session,
            item_id=item_id,
            hint=True,
        )
        .exclude(status="failed")
        .exists()
    )
