from django.db import transaction
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from . import mini_games
from .models import Badge, UserBadge, UserStats, XPTransaction
from .serializers import (
    AnnouncedSerializer,
    BadgeSerializer,
    LeaderboardEntrySerializer,
    UserBadgeSerializer,
    UserStatsSerializer,
    XPTransactionSerializer,
)
from .services import award_xp, get_or_create_stats, safe_check_streak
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


class NewBadgesView(APIView):
    """GET {badges: [...]}, the learner's badges that no page has shown yet, oldest first."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        badges = (
            UserBadge.objects.filter(user=request.user, announced_at=None)
            .select_related("badge")
            .order_by("earned_at", "id")
        )
        return Response({"badges": UserBadgeSerializer(badges, many=True).data})


class AnnouncedBadgesView(APIView):
    """POST {ids: [...]}, these badges are on the learner's screen. Safe to repeat."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = AnnouncedSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        announced = UserBadge.objects.filter(
            user=request.user, id__in=serializer.validated_data["ids"], announced_at=None
        ).update(announced_at=timezone.now())
        return Response({"announced": announced})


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

    VALID_GAMES = mini_games.GAMES
    XP_PER_CORRECT = 2

    def post(self, request):
        game = request.data.get("game", "")
        if game not in self.VALID_GAMES:
            return Response({"detail": "Invalid game."}, status=status.HTTP_400_BAD_REQUEST)
        parsed = mini_games.parse_round(request.data)
        if parsed is None:
            return Response({"detail": "Invalid score."}, status=status.HTTP_400_BAD_REQUEST)
        score, total, moves = parsed
        with transaction.atomic():
            mini_games.save_last_result(request.user, game, score, total, moves)
            if score <= 0:
                return Response({"xp_earned": 0})
            xp = score * self.XP_PER_CORRECT
            stats, txn, new_badges = award_xp(
                request.user,
                activity_type=f"mini_game_{game}",
                xp_amount=xp,
            )
            safe_check_streak(request.user)
        return Response({"xp_earned": xp, "total_xp": stats.total_xp})


class MiniGameResultsView(APIView):
    """GET {results: {game: {score, total, played_at}}}, the learner's last rounds."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        return Response({"results": mini_games.last_results(request.user)})


class TrendReportView(APIView):
    """Aggregated 7-day trend report for the coach panel."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        return Response(weekly_report(request.user))
