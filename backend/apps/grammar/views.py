import random

from django.db.models import Count, Prefetch, Q, prefetch_related_objects
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.attempts import safe_record_attempt
from apps.core.sampling import random_rows
from apps.core.spotting import spots_drill
from apps.core.tagging import points_for_drill_item
from apps.gamification.services import award_xp, check_streak

from .models import (
    GrammarAnswer,
    GrammarCategory,
    GrammarDrillItem,
    GrammarMastery,
    GrammarSession,
    GrammarTopic,
)
from .scoring import status_for, update_mastery
from .serializers import (
    CompleteSessionSerializer,
    GrammarCategorySerializer,
    GrammarDrillItemSerializer,
    GrammarTopicDetailSerializer,
    GrammarTopicListSerializer,
    StartSessionSerializer,
    SubmitAnswerSerializer,
)

# ── XP for grammar drills ───────────────────────────────────────
XP_PER_CORRECT_DRILL = 3
XP_DRILL_PERFECT_BONUS = 10


def _topics_qs_with_prefetches(user):
    """Active grammar topics for the user's target language, with the two
    serializer-fed N+1s eliminated:

    - drill_count_annotated:  Count("drills") in one aggregate query
    - _prefetched_user_mastery: GrammarMastery rows for this user, attached
      to each topic as a 0/1-element list (matches the serializer contract)
    """
    user_mastery = GrammarMastery.objects.filter(user=user)
    return (
        GrammarTopic.objects.filter(is_active=True, language=user.target_language)
        .select_related("category")
        .annotate(drill_count_annotated=Count("drills"))
        .prefetch_related(
            Prefetch("mastery_records", queryset=user_mastery, to_attr="_prefetched_user_mastery")
        )
    )


class HubView(APIView):
    """Aggregated view for /grammar, categories with topic + mastery counts,
    plus a recommended next topic based on weakest mastery / due-for-review."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        lang = request.user.target_language
        categories = GrammarCategory.objects.filter(language=lang).prefetch_related(
            Prefetch(
                "topics",
                queryset=GrammarTopic.objects.filter(is_active=True, language=lang),
                to_attr="active_topics",
            )
        )

        category_payload = []
        all_user_mastery = {
            m.topic_id: m
            for m in GrammarMastery.objects.filter(user=request.user, topic__language=lang)
        }

        for cat in categories:
            topics = cat.active_topics
            if not topics:
                continue
            mastered = sum(
                1
                for t in topics
                if (m := all_user_mastery.get(t.id)) and status_for(m) == "mastered"
            )
            avg_mastery = (
                (
                    sum(
                        (
                            all_user_mastery.get(t.id).mastery_score
                            if all_user_mastery.get(t.id)
                            else 0
                        )
                        for t in topics
                    )
                    / len(topics)
                )
                if topics
                else 0
            )
            category_payload.append(
                {
                    "id": cat.id,
                    "name": cat.name,
                    "slug": cat.slug,
                    "icon": cat.icon,
                    "topic_count": len(topics),
                    "mastered_count": mastered,
                    "avg_mastery": round(avg_mastery, 1),
                }
            )

        # Recommend next topic: due-for-review first, else weakest, else first not-started.
        # The due records come from the mastery rows already loaded above.
        now = timezone.now()
        due_records = [
            m
            for m in all_user_mastery.values()
            if m.next_review_at is not None and m.next_review_at <= now
        ]

        topics_for_card = GrammarTopic.objects.select_related("category").annotate(
            drill_count_annotated=Count("drills")
        )
        recommended = None
        if due_records:
            due = min(due_records, key=lambda m: m.next_review_at)
            recommended = topics_for_card.get(pk=due.topic_id)
        else:
            # weakest non-mastered
            non_mastered = [m for m in all_user_mastery.values() if status_for(m) != "mastered"]
            if non_mastered:
                weakest = min(non_mastered, key=lambda m: m.mastery_score)
                recommended = topics_for_card.get(pk=weakest.topic_id)
            else:
                # first not-started
                started_ids = set(all_user_mastery.keys())
                first_new = (
                    topics_for_card.filter(is_active=True, language=lang)
                    .exclude(id__in=started_ids)
                    .first()
                )
                if first_new:
                    recommended = first_new
        if recommended is not None:
            # The serializer reads the learner's mastery from this list
            # instead of querying for it.
            m = all_user_mastery.get(recommended.id)
            recommended._prefetched_user_mastery = [m] if m else []

        return Response(
            {
                "categories": category_payload,
                "recommended_topic": GrammarTopicListSerializer(
                    recommended, context={"request": request}
                ).data
                if recommended
                else None,
                "total_topics": GrammarTopic.objects.filter(is_active=True, language=lang).count(),
                "total_mastered": sum(
                    1 for m in all_user_mastery.values() if status_for(m) == "mastered"
                ),
                "due_for_review": len(due_records),
            }
        )


class CategoryListView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        cats = GrammarCategory.objects.filter(language=request.user.target_language).annotate(
            topic_count_annotated=Count("topics", filter=Q(topics__is_active=True))
        )
        return Response(GrammarCategorySerializer(cats, many=True).data)


class TopicListView(APIView):
    """List topics, filterable by category and CEFR level."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        qs = _topics_qs_with_prefetches(request.user)

        category_slug = request.query_params.get("category")
        if category_slug:
            qs = qs.filter(category__slug=category_slug)

        level = request.query_params.get("level")
        if level:
            qs = qs.filter(cefr_level=level)

        return Response(
            GrammarTopicListSerializer(qs, many=True, context={"request": request}).data
        )


class TopicDetailView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, slug):
        try:
            topic = GrammarTopic.objects.select_related("category").get(
                slug=slug, is_active=True, language=request.user.target_language
            )
        except GrammarTopic.DoesNotExist:
            return Response({"detail": "Topic not found."}, status=status.HTTP_404_NOT_FOUND)
        return Response(GrammarTopicDetailSerializer(topic, context={"request": request}).data)


class StartSessionView(APIView):
    """Start a drill session for a topic. Returns 8-12 drill items."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = StartSessionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        topic_id = serializer.validated_data.get("topic_id")
        mode = serializer.validated_data.get("mode", "drill")

        if mode == "drill":
            if not topic_id:
                return Response(
                    {"detail": "topic_id required for drill mode."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            try:
                topic = GrammarTopic.objects.get(
                    id=topic_id, is_active=True, language=request.user.target_language
                )
            except GrammarTopic.DoesNotExist:
                return Response({"detail": "Topic not found."}, status=status.HTTP_404_NOT_FOUND)

            drills = list(topic.drills.all())
            if not drills:
                return Response(
                    {"detail": "No drills available for this topic yet."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            random.shuffle(drills)
            drills = drills[:10]

            mastery, _ = GrammarMastery.objects.get_or_create(user=request.user, topic=topic)
            session = GrammarSession.objects.create(
                user=request.user,
                topic=topic,
                mode="drill",
                total=len(drills),
                mastery_before=mastery.mastery_score,
            )
        else:
            # diagnostic, sample one item from each of up to 12 topics at user level
            level = request.user.target_level if hasattr(request.user, "target_level") else "B1"
            lang = request.user.target_language
            topics = list(
                GrammarTopic.objects.filter(is_active=True, cefr_level=level, language=lang)[:12]
            )
            if len(topics) < 5:
                # fall back: any level
                topics = random_rows(GrammarTopic.objects.filter(is_active=True, language=lang), 12)
            # One query for every topic's drills, not one per topic.
            prefetch_related_objects(topics, "drills")
            drills = []
            for t in topics:
                items = list(t.drills.all())
                if items:
                    drills.append(random.choice(items))
            if not drills:
                return Response(
                    {"detail": "No drills available yet."}, status=status.HTTP_400_BAD_REQUEST
                )

            session = GrammarSession.objects.create(
                user=request.user,
                topic=None,
                mode="diagnostic",
                total=len(drills),
            )

        return Response(
            {
                "session_id": session.id,
                "mode": mode,
                "topic": GrammarTopicListSerializer(
                    session.topic, context={"request": request}
                ).data
                if session.topic
                else None,
                "items": GrammarDrillItemSerializer(drills, many=True).data,
            },
            status=status.HTTP_201_CREATED,
        )


class SubmitAnswerView(APIView):
    """Submit a single answer within a session. Records but doesn't grade ,
    grading is client-side (we send correct_answer with each item)."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, session_id):
        try:
            session = GrammarSession.objects.get(id=session_id, user=request.user)
        except GrammarSession.DoesNotExist:
            return Response({"detail": "Session not found."}, status=status.HTTP_404_NOT_FOUND)
        if session.completed_at:
            return Response(
                {"detail": "Session already completed."}, status=status.HTTP_400_BAD_REQUEST
            )

        serializer = SubmitAnswerSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        drill = GrammarDrillItem.objects.filter(
            id=serializer.validated_data["drill_item_id"]
        ).first()
        is_correct = serializer.validated_data["is_correct"]

        answer = GrammarAnswer.objects.create(
            session=session,
            drill_item=drill,
            user_answer=serializer.validated_data["user_answer"],
            is_correct=is_correct,
        )
        if is_correct:
            session.score += 1
            session.save(update_fields=["score"])

        safe_record_attempt(
            request.user,
            source="grammar_drill",
            source_ref=f"grammar_answer:{answer.id}",
            skill="structures",
            is_correct=is_correct,
            score=1.0 if is_correct else 0.0,
            prompt=drill.prompt if drill else "",
            user_answer=answer.user_answer,
            expected_answer=drill.correct_answer if drill else "",
            points=lambda: points_for_drill_item(drill) if drill else [],
            spot=spots_drill(drill),
        )

        return Response({"ok": True, "running_score": session.score})


class CompleteSessionView(APIView):
    """Mark session complete, update mastery, award XP."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, session_id):
        try:
            session = GrammarSession.objects.get(id=session_id, user=request.user)
        except GrammarSession.DoesNotExist:
            return Response({"detail": "Session not found."}, status=status.HTTP_404_NOT_FOUND)
        if session.completed_at:
            return Response(CompleteSessionSerializer(session).data)

        session.completed_at = timezone.now()

        if session.topic:
            mastery, _ = GrammarMastery.objects.get_or_create(
                user=request.user, topic=session.topic
            )
            update_mastery(mastery, session.score, session.total)
            session.mastery_after = mastery.mastery_score

        session.save()

        xp = session.score * XP_PER_CORRECT_DRILL
        if session.total > 0 and session.score == session.total:
            xp += XP_DRILL_PERFECT_BONUS
        if xp > 0:
            _, txn, _ = award_xp(
                request.user,
                activity_type=f"grammar_{session.mode}",
                xp_amount=xp,
                source_id=f"grammar_session_{session.id}",
            )
            if txn is None:
                xp = 0
        check_streak(request.user)

        data = CompleteSessionSerializer(session).data
        data["xp_earned"] = xp
        return Response(data)
