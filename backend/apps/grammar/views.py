import random
import re

from django.db import transaction
from django.db.models import Count, Prefetch, Q, prefetch_related_objects
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.attempts import safe_record_attempt
from apps.core.grading import check_choice, check_typed_grammar
from apps.core.params import text_param
from apps.core.sampling import random_rows
from apps.core.spotting import spots_drill
from apps.core.tagging import points_for_drill_item
from apps.gamification.constants import XPActivity
from apps.gamification.services import Award, record_activity, safe_check_streak

from .models import (
    GrammarAnswer,
    GrammarCategory,
    GrammarDrillItem,
    GrammarMastery,
    GrammarSession,
    GrammarTopic,
)
from .reopen import open_body, standing, topic_body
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

# What a session with every answer right earns on top of its XP per answer.
XP_DRILL_PERFECT_BONUS = 10


TOPIC_ORDER = ("category__order", "order", "cefr_level", "id")


def _topics_qs_with_prefetches(user):
    """Active grammar topics for the user's target language, with the two
    serializer-fed N+1s eliminated:

    - drill_count_annotated:  Count("drills") in one aggregate query
    - _prefetched_user_mastery: GrammarMastery rows for this user, attached
      to each topic as a 0/1-element list (matches the serializer contract)

    Ordered by TOPIC_ORDER, the model's order: Django drops Meta.ordering
    from a query that groups by an aggregate (#116).
    """
    user_mastery = GrammarMastery.objects.filter(user=user)
    return (
        GrammarTopic.objects.filter(is_active=True, language=user.target_language)
        .select_related("category")
        .annotate(drill_count_annotated=Count("drills"))
        .prefetch_related(
            Prefetch("mastery_records", queryset=user_mastery, to_attr="_prefetched_user_mastery")
        )
        .order_by(*TOPIC_ORDER)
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
                # first not-started, in the order of the topic list
                started_ids = set(all_user_mastery.keys())
                first_new = (
                    topics_for_card.filter(is_active=True, language=lang)
                    .exclude(id__in=started_ids)
                    .order_by(*TOPIC_ORDER)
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
        # Ordered here: Django drops Meta.ordering from a query that groups by an aggregate (#116).
        cats = (
            GrammarCategory.objects.filter(language=request.user.target_language)
            .annotate(topic_count_annotated=Count("topics", filter=Q(topics__is_active=True)))
            .order_by("order", "name")
        )
        return Response(GrammarCategorySerializer(cats, many=True).data)


class TopicListView(APIView):
    """List topics, filterable by category and CEFR level."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        qs = _topics_qs_with_prefetches(request.user)

        category_slug = text_param(request, "category")
        if category_slug:
            qs = qs.filter(category__slug=category_slug)

        level = text_param(request, "level")
        if level:
            qs = qs.filter(cefr_level=level)

        return Response(
            GrammarTopicListSerializer(qs, many=True, context={"request": request}).data
        )


class TopicDetailView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, slug):
        try:
            topic = GrammarTopic.objects.select_related("category", "video").get(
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
            items = GrammarDrillItemSerializer(drills, many=True).data

            mastery, _ = GrammarMastery.objects.get_or_create(user=request.user, topic=topic)
            session = GrammarSession.objects.create(
                user=request.user,
                topic=topic,
                mode="drill",
                total=len(drills),
                items=_kept(items),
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

            items = GrammarDrillItemSerializer(drills, many=True).data
            session = GrammarSession.objects.create(
                user=request.user,
                topic=None,
                mode="diagnostic",
                total=len(drills),
                items=_kept(items),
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
                "items": items,
            },
            status=status.HTTP_201_CREATED,
        )


def _kept(items):
    """What a session keeps of its questions: which, and their choices as shown."""
    return [{"id": item["id"], "options": item["options"]} for item in items]


def _about(session):
    return {"mode": session.mode, "topic": topic_body(session)}


def _not_resumable(session):
    """No question of the drill is left to show: the page offers a new one."""
    return Response({"code": "not_resumable", **_about(session)}, status=status.HTTP_410_GONE)


class SessionView(APIView):
    """One drill of the learner, to open it again from its link.

    An open one as it was started, with what was answered; a finished one its result.
    410 for one that cannot be shown again: it was begun before a session kept its
    questions, or none of them is left.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, session_id):
        session = (
            GrammarSession.objects.select_related("topic")
            .filter(id=session_id, user=request.user)
            .first()
        )
        if session is None:
            return Response(
                {"detail": "Session not found.", "code": "session_not_found"},
                status=status.HTTP_404_NOT_FOUND,
            )
        about = _about(session)
        if session.completed_at:
            session.user = request.user
            result = CompleteSessionSerializer(session).data
            return Response(
                {"completed": True, "session_id": session.id, **about, "result": result}
            )
        body = open_body(session)
        if body is None:
            return _not_resumable(session)
        return Response({"completed": False, "session_id": session.id, **about, **body})


def _check(drill, given):
    if drill.type == "mcq":
        return check_choice(given, drill.correct_answer)
    accepted = [drill.correct_answer]
    if drill.type == "error_detect":
        # The wrong word as it stands in the sentence: "j'ai" for "ai".
        accepted += re.findall(rf"\b\w+['’]{re.escape(drill.correct_answer)}\b", drill.prompt)
    return check_typed_grammar(given, accepted)


class SubmitAnswerView(APIView):
    """Check a single answer within a session and record it.

    The server decides (apps.core.grading, the check Today uses). An item counts once
    per session, with its first answer: a repeat, such as a retry after a lost reply,
    changes nothing, and gets that answer and its verdict back, with `already_answered`
    when it is another answer."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, session_id):
        with transaction.atomic():
            return self._answer(request, session_id)

    def _answer(self, request, session_id):
        # Locked, so two copies of one answer cannot both count.
        session = (
            GrammarSession.objects.select_for_update()
            .filter(id=session_id, user=request.user)
            .first()
        )
        # The codes tell the page whether the whole drill is over or only this item.
        if session is None:
            return Response(
                {"detail": "Session not found.", "code": "session_not_found"},
                status=status.HTTP_404_NOT_FOUND,
            )
        if session.completed_at:
            return Response(
                {"detail": "Session already completed.", "code": "session_over"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = SubmitAnswerSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        item_id = serializer.validated_data["drill_item_id"]
        # A session from before its questions were kept takes any item, as it did.
        asked = session.items is None or any(row["id"] == item_id for row in session.items)
        drill = GrammarDrillItem.objects.filter(id=item_id).first() if asked else None
        if drill is None:
            return Response(
                {"detail": "Drill item not found.", "code": "item_gone"},
                status=status.HTTP_404_NOT_FOUND,
            )

        given = serializer.validated_data["user_answer"]
        first = session.answers.filter(drill_item=drill).first()
        other = first is not None and first.user_answer != given
        if first is not None:
            given = first.user_answer
        verdict = _check(drill, given)
        correct = verdict.correct if first is None else first.is_correct
        if first is None:
            self._record(request.user, session, drill, given, correct)

        return Response(
            {
                "ok": True,
                "correct": correct,
                "spelling": verdict.spelling if correct else None,
                "user_answer": given,
                "already_answered": other,
                "running_score": session.score,
                "correct_answer": drill.correct_answer,
                "explanation": drill.explanation,
            }
        )

    def _record(self, user, session, drill, given, is_correct):
        answer = GrammarAnswer.objects.create(
            session=session, drill_item=drill, user_answer=given, is_correct=is_correct
        )
        if is_correct:
            session.score += 1
            session.save(update_fields=["score"])

        # A drill opened again after the learner changed language is not in the new one's
        # statistics.
        if drill.language != user.target_language:
            safe_check_streak(user)
            return
        safe_record_attempt(
            user,
            source="grammar_drill",
            source_ref=f"grammar_answer:{answer.id}",
            skill="structures",
            is_correct=is_correct,
            score=1.0 if is_correct else 0.0,
            prompt=drill.prompt,
            user_answer=answer.user_answer,
            expected_answer=drill.correct_answer,
            points=lambda: points_for_drill_item(drill),
            spot=spots_drill(drill),
            helped=is_correct and drill.id in session.helped,
        )
        safe_check_streak(user)


class CompleteSessionView(APIView):
    """Mark session complete, update mastery, award XP. A session completes once."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, session_id):
        with transaction.atomic():
            return self._complete(request, session_id)

    def _complete(self, request, session_id):
        # Locked as in SubmitAnswerView, so a second request finds it completed.
        session = (
            GrammarSession.objects.select_for_update()
            .filter(id=session_id, user=request.user)
            .first()
        )
        if session is None:
            return Response({"detail": "Session not found."}, status=status.HTTP_404_NOT_FOUND)
        if session.completed_at:
            return Response(CompleteSessionSerializer(session).data)

        # A question removed since the start counts neither way. A session from before its
        # questions were kept has the numbers of its start.
        if session.items is not None:
            session.score, session.total = standing(session)
            if not session.total:
                return _not_resumable(session)
        session.completed_at = timezone.now()

        if session.topic:
            mastery, _ = GrammarMastery.objects.get_or_create(
                user=request.user, topic=session.topic
            )
            update_mastery(mastery, session.score, session.total)
            session.mastery_after = mastery.mastery_score

        session.save()

        perfect = session.total > 0 and session.score == session.total
        recorded = record_activity(
            request.user,
            Award(
                XPActivity.GRAMMAR,
                f"grammar_session_{session.id}",
                kind=session.mode,
                times=session.score,
                bonus=XP_DRILL_PERFECT_BONUS if perfect else 0,
            ),
        )

        data = CompleteSessionSerializer(session).data
        data["xp_earned"] = recorded.xp
        return Response(data)
