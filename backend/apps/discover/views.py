from django.db import models, transaction
from django.db.models import BooleanField, Case, Exists, OuterRef, Value, When
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.models import DailySession
from apps.core.params import text_param
from apps.core.sessions.builder import session_date
from apps.core.sessions.selection import learner_level
from apps.gamification.constants import XPActivity
from apps.gamification.services import Award, record_activity

from .cards import generate_learner_cards
from .magazine import order_news
from .models import DiscoverCard, UserDiscoverHistory
from .news import generate_news_cards
from .serializers import (
    DiscoverCardSerializer,
    NewsDetailSerializer,
    NewsListSerializer,
)


def _annotate_user_history(qs, user):
    user_history = UserDiscoverHistory.objects.filter(
        user=user,
        card=OuterRef("pk"),
    )
    return qs.annotate(
        seen=Exists(user_history),
        interacted=Case(
            When(
                Exists(user_history.filter(interacted=True)),
                then=Value(True),
            ),
            default=Value(False),
            output_field=BooleanField(),
        ),
    )


class FeedPagination(PageNumberPagination):
    page_size = 20


class FeedView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        # Discover used to filter on `expires_at__gt=now` which left the
        # surface looking near-empty after a week, generators only produce
        # one card per type per day. Show everything that hasn't been
        # explicitly cleaned up; the `seen` ordering below pushes already-
        # consumed cards to the bottom so freshness still wins.
        # News keeps its own expiry filter (see NewsListView).
        qs = DiscoverCard.objects.filter(language=request.user.target_language).exclude(type="news")

        qs = _annotate_user_history(qs, request.user)

        # Order: unseen first, then by generated_at descending
        qs = qs.order_by("seen", "-generated_at", "-id")

        paginator = FeedPagination()
        page = paginator.paginate_queryset(qs, request)
        serializer = DiscoverCardSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)


class GenerateMoreView(APIView):
    """Fresh Discover cards on demand, in the requester's language only.

    POST body (optional): {"rounds": <int 1-5>}. Each round makes up to one
    word, grammar and trivia card, so rounds=3 yields up to 9 new cards.
    Trivia uses the per-user picker, so a template is never repeated in
    the feed.
    """

    permission_classes = (permissions.IsAuthenticated,)
    DEFAULT_ROUNDS = 3
    MAX_ROUNDS = 5

    def post(self, request):
        rounds = request.data.get("rounds", self.DEFAULT_ROUNDS)
        try:
            rounds = max(1, min(int(rounds), self.MAX_ROUNDS))
        except (TypeError, ValueError):
            rounds = self.DEFAULT_ROUNDS

        cards = generate_learner_cards(request.user, rounds=rounds)

        serializer = DiscoverCardSerializer(cards, many=True)
        return Response(
            {
                "generated": len(cards),
                "rounds": rounds,
                "cards": serializer.data,
            }
        )


class InteractView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    # One transaction: a card is marked as opened together with its XP, or not at all.
    @transaction.atomic
    def post(self, request, card_id):
        card = get_object_or_404(DiscoverCard, pk=card_id, language=request.user.target_language)

        history, created = UserDiscoverHistory.objects.get_or_create(
            user=request.user,
            card=card,
            defaults={"interacted": True},
        )

        if not created and history.interacted:
            return Response(
                {
                    "already_interacted": True,
                    "xp_earned": 0,
                }
            )

        if not history.interacted:
            history.interacted = True
            history.save()

        recorded = record_activity(request.user, Award(XPActivity.DISCOVER_INTERACT, str(card.pk)))

        return Response(
            {
                "already_interacted": False,
                "xp_earned": recorded.xp,
                "total_xp": recorded.total_xp,
            }
        )


# ── News ────────────────────────────────────────────────────────────


class NewsListPagination(PageNumberPagination):
    page_size = 24


def _todays_article_id(user):
    """The article of the learner's session for their session day: one query, or none."""
    if user.target_language != "fr":
        return None
    return (
        DailySession.objects.filter(user=user, date=session_date(user))
        .values_list("article_id", flat=True)
        .first()
    )


class NewsListView(APIView):
    """List news articles in the order of order_news. Optional ?topic=politics filter.

    The usual page, {count, next, previous, results}, with "topics" beside it: the number of
    live articles of every topic, whatever the filter."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        now = timezone.now()
        live = DiscoverCard.objects.filter(
            type="news",
            language=request.user.target_language,
        ).filter(models.Q(expires_at__isnull=True) | models.Q(expires_at__gt=now))
        qs = live

        topic = text_param(request, "topic")
        if topic:
            qs = qs.filter(topic=topic)

        qs = order_news(_annotate_user_history(qs, request.user), learner_level(request.user))

        today_id = _todays_article_id(request.user)
        paginator = NewsListPagination()
        page = paginator.paginate_queryset(qs, request)
        serializer = NewsListSerializer(page, many=True, context={"today_article_id": today_id})

        # Topics + counts for the filter chips: the same live articles as the list.
        topic_counts = list(
            live.values("topic").annotate(count=models.Count("id")).order_by("-count", "topic")
        )

        response = paginator.get_paginated_response(serializer.data)
        response.data["topics"] = topic_counts
        return response


class NewsDetailView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, pk):
        qs = DiscoverCard.objects.filter(type="news", pk=pk, language=request.user.target_language)
        qs = _annotate_user_history(qs, request.user)
        card = qs.first()
        if card is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        # Mark as seen (no XP yet, XP is awarded on explicit interact)
        UserDiscoverHistory.objects.get_or_create(user=request.user, card=card)

        serializer = NewsDetailSerializer(card)
        return Response(serializer.data)


class NewsGenerateView(APIView):
    """Fresh news cards on demand, in the learner's language.

    POST body (optional):
      - "topic": read only that topic's RSS sources (unknown: every source).
      - "count": how many cards to make (default 3, max 5).

    News is RSS only: every card is a real headline rewritten for learners.
    When the feeds have nothing new (or the language has no sources), the
    answer is a 503 and nothing is invented; the list keeps what it has.
    """

    permission_classes = (permissions.IsAuthenticated,)
    DEFAULT_COUNT = 3
    MAX_COUNT = 5

    def post(self, request):
        topic = request.data.get("topic") or None

        try:
            count = max(1, min(int(request.data.get("count", self.DEFAULT_COUNT)), self.MAX_COUNT))
        except (TypeError, ValueError):
            count = self.DEFAULT_COUNT

        cards = generate_news_cards(language=request.user.target_language, topic=topic, count=count)
        if not cards:
            return Response(
                {"detail": "No new articles from the news sources right now."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        serializer = NewsDetailSerializer(cards, many=True)
        return Response(
            {"generated": len(cards), "cards": serializer.data},
            status=status.HTTP_201_CREATED,
        )
