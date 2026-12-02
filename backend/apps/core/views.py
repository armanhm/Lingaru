from datetime import timedelta

from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from .mistakes import MAX_POINTS, mistakes_by_point
from .models import Attempt
from .serializers import LastMistakeSerializer, MapPointSerializer

DEFAULT_DAYS = 30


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
