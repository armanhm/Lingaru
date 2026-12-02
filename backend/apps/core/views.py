from collections import defaultdict
from datetime import timedelta

from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Attempt, MapPoint
from .serializers import LastMistakeSerializer, MapPointSerializer

DEFAULT_DAYS = 30
MAX_POINTS = 20
SPECIFIC_KINDS = ("word", "grammar")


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

        # (attempt, attempt time, point, point kind) for every tagged mistake in the window.
        through = Attempt.points.through.objects.filter(attempt__in=mistakes).values_list(
            "attempt_id", "attempt__created_at", "mappoint_id", "mappoint__kind"
        )
        kinds_by_attempt = defaultdict(set)
        rows = []
        for attempt_id, created_at, point_id, kind in through:
            kinds_by_attempt[attempt_id].add(kind)
            rows.append((attempt_id, created_at, point_id, kind))

        stats = {}  # point_id -> {"count", "last_at", "last_id", "covered"}
        for attempt_id, created_at, point_id, kind in rows:
            s = stats.setdefault(
                point_id,
                {
                    "kind": kind,
                    "count": 0,
                    "last_at": created_at,
                    "last_id": attempt_id,
                    "covered": 0,
                },
            )
            s["count"] += 1
            if (created_at, attempt_id) > (s["last_at"], s["last_id"]):
                s["last_at"], s["last_id"] = created_at, attempt_id
            if kind == "theme" and kinds_by_attempt[attempt_id] & set(SPECIFIC_KINDS):
                s["covered"] += 1

        # A theme goes only when every mistake that carries it also has a word or grammar point.
        visible = {
            pid: s
            for pid, s in stats.items()
            if not (s["kind"] == "theme" and s["covered"] == s["count"])
        }
        ranked = sorted(
            visible.items(), key=lambda kv: (kv[1]["count"], kv[1]["last_at"]), reverse=True
        )[:MAX_POINTS]

        point_ids = [pid for pid, _ in ranked]
        points = MapPoint.objects.in_bulk(point_ids)
        last_attempts = Attempt.objects.in_bulk([s["last_id"] for _, s in ranked])

        correct_after = defaultdict(int)
        if ranked:
            earliest = min(s["last_at"] for _, s in ranked)
            correct_rows = Attempt.points.through.objects.filter(
                mappoint_id__in=point_ids,
                attempt__user=user,
                attempt__is_correct=True,
                attempt__created_at__gt=earliest,
            ).values_list("mappoint_id", "attempt__created_at")
            for point_id, created_at in correct_rows:
                if created_at > stats[point_id]["last_at"]:
                    correct_after[point_id] += 1

        return Response(
            {
                "days": days,
                "total_mistakes": totals["total"],
                "untagged_mistakes": totals["untagged"],
                "points": [
                    {
                        "point": MapPointSerializer(points[pid]).data,
                        "mistakes": s["count"],
                        "correct_since_last_mistake": correct_after[pid],
                        "last_mistake": LastMistakeSerializer(last_attempts[s["last_id"]]).data,
                    }
                    for pid, s in ranked
                ],
            }
        )
