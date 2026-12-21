from rest_framework import permissions, status
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Badge, UserBadge, UserStats, XPTransaction
from .serializers import (
    BadgeSerializer,
    LeaderboardEntrySerializer,
    UserBadgeSerializer,
    UserStatsSerializer,
    XPTransactionSerializer,
)
from .services import award_xp, get_or_create_stats
from .trend import weekly_report


class StatsView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        stats = get_or_create_stats(request.user)

        # Compute rank (position by total_xp descending)
        rank = UserStats.objects.filter(total_xp__gt=stats.total_xp).count() + 1
        stats.rank = rank

        serializer = UserStatsSerializer(stats)
        return Response(serializer.data)


class BadgesView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        earned_qs = (
            UserBadge.objects.filter(
                user=request.user,
            )
            .select_related("badge")
            .order_by("-earned_at")
        )

        earned_ids = set(earned_qs.values_list("badge_id", flat=True))
        available_qs = Badge.objects.exclude(id__in=earned_ids)
        context = {
            "stats": get_or_create_stats(request.user),
            "user": request.user,
            "progress_cache": {},
        }

        return Response(
            {
                "earned": UserBadgeSerializer(earned_qs, many=True).data,
                "available": BadgeSerializer(available_qs, many=True, context=context).data,
            }
        )


class LeaderboardPagination(PageNumberPagination):
    page_size = 50
    max_page_size = 50


class LeaderboardView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        # user_id breaks ties, so learners with the same XP keep their order
        # between loads (and pages).
        qs = UserStats.objects.select_related("user").order_by("-total_xp", "user_id")
        paginator = LeaderboardPagination()
        page = paginator.paginate_queryset(qs, request)
        serializer = LeaderboardEntrySerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)


class HistoryPagination(PageNumberPagination):
    page_size = 20


class HistoryView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        qs = XPTransaction.objects.filter(user=request.user)
        paginator = HistoryPagination()
        page = paginator.paginate_queryset(qs, request)
        serializer = XPTransactionSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)


class MiniGameScoreView(APIView):
    """POST {game, score, total}, award XP for mini-game completion."""

    permission_classes = (permissions.IsAuthenticated,)

    VALID_GAMES = {
        "word_scramble",
        "match_pairs",
        "gender_snap",
        "speed_round",
        "missing_letter",
        "listening_challenge",
    }
    XP_PER_CORRECT = 2

    def post(self, request):
        game = request.data.get("game", "")
        score = int(request.data.get("score", 0))
        total = int(request.data.get("total", 0))
        if game not in self.VALID_GAMES:
            return Response({"detail": "Invalid game."}, status=status.HTTP_400_BAD_REQUEST)
        if score <= 0:
            return Response({"xp_earned": 0})
        xp = score * self.XP_PER_CORRECT
        stats, txn, new_badges = award_xp(
            request.user,
            activity_type=f"mini_game_{game}",
            xp_amount=xp,
        )
        return Response({"xp_earned": xp, "total_xp": stats.total_xp})


class TrendReportView(APIView):
    """Aggregated 7-day trend report for the coach panel."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        return Response(weekly_report(request.user))
