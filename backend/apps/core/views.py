from datetime import timedelta

from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import permissions
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import APIView

from .mistakes import MAX_POINTS, mistakes_by_point
from .models import Attempt
from .serializers import (
    LastMistakeSerializer,
    MapPointSerializer,
    key_vocabulary,
    today_payload,
)
from .sessions.builder import build_session, session_date
from .sessions.today import InvalidAnswer, UnknownItem, UnknownSession, answer_item, summary

DEFAULT_DAYS = 30
MAX_ID = 2**63 - 1


def _parse_days(raw):
    if raw is None:
        return DEFAULT_DAYS
    try:
        days = int(raw)
    except (TypeError, ValueError):
        return None
    return days if 1 <= days <= 365 else None


class MistakesByPointView(APIView):
    """GET /api/core/mistakes/by-point/?days=30, the user's mistakes grouped by map point.

    Uses a fixed number of queries whatever the number of points.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        days = _parse_days(request.query_params.get("days"))
        if days is None:
            return Response({"detail": "days must be an integer from 1 to 365."}, status=400)

        user = request.user
        since = timezone.now() - timedelta(days=days)
        mistakes = Attempt.objects.filter(user=user, is_correct=False, created_at__gte=since)

        totals = mistakes.aggregate(
            total=Count("id", distinct=True),
            untagged=Count("id", filter=Q(points__isnull=True), distinct=True),
        )

        ranked = mistakes_by_point(user, since, MAX_POINTS)

        return Response(
            {
                "days": days,
                "total_mistakes": totals["total"],
                "untagged_mistakes": totals["untagged"],
                "points": [
                    {
                        "point": MapPointSerializer(r["point"]).data,
                        "mistakes": r["mistakes"],
                        "correct_since_last_mistake": r["correct_since_last_mistake"],
                        "last_mistake": LastMistakeSerializer(r["last_attempt"]).data,
                    }
                    for r in ranked
                ],
            }
        )


def _todays_session(user):
    """The learner's session for their session day (from 03:00 local), built on demand
    without AI. Between midnight and 03:00 this is still the evening's session."""
    if user.target_language != "fr":
        raise NotFound()
    return build_session(user, session_date(user), allow_ai=False)


class TodayView(APIView):
    """GET /api/core/today/, the learner's session for today; French learners only."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        session = _todays_session(request.user)
        session.last_opened_at = timezone.now()
        session.save(update_fields=["last_opened_at"])
        return Response(today_payload(session))


class TodayAnswerView(APIView):
    """POST /api/core/today/answer/ {"session_id", "item_id", "answer"}, checked on the server."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        if request.user.target_language != "fr":
            raise NotFound()
        session_id = request.data.get("session_id")
        item_id = request.data.get("item_id")
        if (
            not isinstance(session_id, int)
            or isinstance(session_id, bool)
            or not isinstance(item_id, str)
            or "answer" not in request.data
        ):
            return Response({"detail": "session_id, item_id and answer are required."}, status=400)
        if not 1 <= session_id <= MAX_ID:
            raise NotFound()
        try:
            session, result = answer_item(session_id, request.user, item_id, request.data["answer"])
        except (UnknownSession, UnknownItem):
            raise NotFound() from None
        except InvalidAnswer:
            return Response({"detail": "That is not a valid answer for this question."}, status=400)
        return Response(
            {
                "correct": result["correct"],
                "expected": result["expected"],
                "explanation": result["explanation"],
                **summary(session),
                # The vocabulary as it may be shown now: an answer can reveal translations.
                "key_vocabulary": key_vocabulary(session),
            }
        )
