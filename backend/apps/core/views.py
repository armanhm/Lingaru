from datetime import timedelta

from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import permissions
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import APIView

from .home import build_home
from .learner.feedback import InvalidFeedback, SessionClosed, apply_feedback
from .learner.feedback import UnknownSession as UnknownFeedbackSession
from .learner.interests import (
    TOPICS,
    interest_weights,
    pick_interests,
    skip_interests,
    toggle_interest,
)
from .mistakes import MAX_POINTS, mistakes_by_point
from .models import (
    Attempt,
    DailySession,
    LearnerProfile,
    PracticeAnswer,
    ReviewSession,
    TopicInterest,
)
from .practice.answers import (
    InvalidText,
    UnknownPracticeItem,
    find_item,
    requeue_stale,
    send_answer,
)
from .serializers import (
    LastMistakeSerializer,
    MapPointSerializer,
    key_vocabulary,
    point_labels,
    practice_payload,
    today_payload,
)
from .sessions import review
from .sessions.builder import build_session, mark_seen, session_date
from .sessions.today import (
    InvalidAnswer,
    UnknownItem,
    UnknownSession,
    answer_item,
    flat_summary,
    summary,
)
from .sky import sky_for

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
    """GET /api/core/today/, the learner's session for today; French learners only.

    Every GET marks the learner as seen, which keeps them active for the nightly run.
    Only the Today page counts as opening the session: it sends `?open=1`, which stamps
    `last_opened_at` (the interest signal). The dashboard widget's plain GET does not.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        session = _todays_session(request.user)
        mark_seen(request.user)
        if request.query_params.get("open") == "1":
            session.last_opened_at = timezone.now()
            session.save(update_fields=["last_opened_at"])
            requeue_stale(session)
        return Response(today_payload(session))


def _answer_response(session, answer):
    item = find_item(session, answer.item_id)
    return practice_payload(item, answer, point_labels([answer], [item]))


class TodayPracticeView(APIView):
    """POST /api/core/today/practice/ {"session_id", "item_id", "text" | "skip": true}.

    The first answer to an item wins; a repeat returns the stored one. A text answer is
    marked in the background: poll the detail URL.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        if request.user.target_language != "fr":
            raise NotFound()
        data = request.data
        session_id = data.get("session_id")
        item_id = data.get("item_id")
        skip = data.get("skip") is True
        if (
            not isinstance(session_id, int)
            or isinstance(session_id, bool)
            or not isinstance(item_id, str)
            or (not skip and "text" not in data)
        ):
            return Response(
                {"detail": "session_id, item_id and text or skip are required."}, status=400
            )
        if not 1 <= session_id <= MAX_ID:
            raise NotFound()
        session = DailySession.objects.filter(pk=session_id, user=request.user).first()
        if session is None:
            raise NotFound()
        try:
            item = find_item(session, item_id)
        except UnknownPracticeItem:
            raise NotFound() from None
        try:
            answer = send_answer(request.user, session, item, text=data.get("text"), skip=skip)
        except InvalidText:
            return Response(
                {"detail": "That answer is too short or too long for this exercise."}, status=400
            )
        return Response(practice_payload(item, answer, point_labels([answer], [item])))


class TodayPracticeDetailView(APIView):
    """GET /api/core/today/practice/<id>/, one of the learner's own answers (the poll)."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, answer_id):
        if request.user.target_language != "fr":
            raise NotFound()
        answer = (
            PracticeAnswer.objects.select_related("session")
            .filter(pk=answer_id, user=request.user)
            .first()
        )
        if answer is None:
            raise NotFound()
        try:
            return Response(_answer_response(answer.session, answer))
        except UnknownPracticeItem:
            raise NotFound() from None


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
                # The stored answer: the first one counts, whatever a later one says.
                "given": result.get("given"),
                "correct": result["correct"],
                "expected": result["expected"],
                "explanation": result["explanation"],
                **({"spelling": result["spelling"]} if result.get("spelling") else {}),
                **({"trap_title": result["trap_title"]} if result.get("trap_title") else {}),
                **flat_summary(session),
                "helped": bool(result.get("helped")),
                # The vocabulary as it may be shown now: an answer can reveal translations.
                "key_vocabulary": key_vocabulary(session),
            }
        )


class TodayFeedbackView(APIView):
    """POST /api/core/today/feedback/ {"session_id", "kind", "value", ...}, undoable feedback."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        if request.user.target_language != "fr":
            raise NotFound()
        if not isinstance(request.data, dict):
            return Response({"detail": "A JSON object is required."}, status=400)
        session_id = request.data.get("session_id")
        if not isinstance(session_id, int) or isinstance(session_id, bool):
            return Response({"detail": "session_id is required."}, status=400)
        if not 1 <= session_id <= MAX_ID:
            raise NotFound()
        try:
            feedback = apply_feedback(
                request.user, session_id, request.data.get("kind"), request.data
            )
        except UnknownFeedbackSession:
            raise NotFound() from None
        except InvalidFeedback as error:
            return Response({"detail": str(error)}, status=400)
        except SessionClosed:
            return Response({"detail": "This session is closed."}, status=409)
        return Response(feedback)


def _interests_payload(user):
    picked = set(
        TopicInterest.objects.filter(user=user, picked=True).values_list("topic", flat=True)
    )
    weights = interest_weights(user)
    return {
        "set": LearnerProfile.objects.filter(user=user, interests_set=True).exists(),
        "topics": [{"topic": t, "picked": t in picked, "weight": weights[t]} for t in TOPICS],
    }


class InterestsView(APIView):
    """The learner's topic interests: GET to read, POST to pick or skip, PATCH to toggle one."""

    permission_classes = (permissions.IsAuthenticated,)

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if request.user.target_language != "fr":
            raise NotFound()

    def get(self, request):
        return Response(_interests_payload(request.user))

    def post(self, request):
        if not isinstance(request.data, dict):
            return Response({"detail": "A JSON object is required."}, status=400)
        if request.data.get("skip") is True:
            skip_interests(request.user)
            return Response(_interests_payload(request.user))
        picked = request.data.get("picked")
        if not isinstance(picked, list) or not picked or not all(t in TOPICS for t in picked):
            return Response(
                {"detail": "picked must be a list of known topics, or skip must be true."},
                status=400,
            )
        pick_interests(request.user, picked)
        return Response(_interests_payload(request.user))

    def patch(self, request):
        if not isinstance(request.data, dict):
            return Response({"detail": "A JSON object is required."}, status=400)
        topic = request.data.get("topic")
        picked = request.data.get("picked")
        if topic not in TOPICS or not isinstance(picked, bool):
            return Response({"detail": "topic must be known and picked true or false."}, status=400)
        toggle_interest(request.user, topic, picked)
        return Response(_interests_payload(request.user))


class FrenchLearnerView(APIView):
    """An endpoint for learners of French only; everyone else gets 404, as on Today."""

    permission_classes = (permissions.IsAuthenticated,)

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if request.user.target_language != "fr":
            raise NotFound()
        review_id = kwargs.get("review_id")
        if review_id is not None and not 1 <= review_id <= MAX_ID:
            raise NotFound()


class ReviewView(FrenchLearnerView):
    """GET /api/core/review/, what Today's review line needs;
    POST {"mode": "due" | "weakest"} starts a review, or resumes today's unfinished one."""

    def get(self, request):
        return Response(review.due_summary(request.user, timezone.now()))

    def post(self, request):
        mode = request.data.get("mode") if isinstance(request.data, dict) else None
        if mode not in review.MODES:
            return Response({"detail": "mode must be due or weakest."}, status=400)
        try:
            started = review.start_review(request.user, mode)
        except review.NothingToReview:
            return Response({"detail": "Nothing to review."}, status=409)
        return Response(review.review_payload(started, request.user))


class ReviewDetailView(FrenchLearnerView):
    """GET /api/core/review/<id>/, one of the learner's reviews."""

    def get(self, request, review_id):
        found = ReviewSession.objects.filter(pk=review_id, user=request.user).first()
        if found is None:
            raise NotFound()
        return Response(review.review_payload(found, request.user))


class ReviewAnswerView(FrenchLearnerView):
    """POST /api/core/review/<id>/answer/ {"item_id", "answer"}, checked on the server."""

    def post(self, request, review_id):
        data = request.data if isinstance(request.data, dict) else {}
        item_id = data.get("item_id")
        if not isinstance(item_id, str) or "answer" not in data:
            return Response({"detail": "item_id and answer are required."}, status=400)
        try:
            found, result = review.answer_review_item(
                review_id, request.user, item_id, data["answer"]
            )
        except (review.UnknownReview, UnknownItem):
            raise NotFound() from None
        except InvalidAnswer:
            return Response({"detail": "That is not a valid answer for this question."}, status=400)
        return Response(
            {
                "correct": result["correct"],
                "helped": bool(result.get("helped")),
                "result": result,
                "summary": summary(found),
            }
        )


class ReviewFeedbackView(FrenchLearnerView):
    """POST /api/core/review/<id>/feedback/ {"item_id", "value"}, "Not useful" and its undo."""

    def post(self, request, review_id):
        data = request.data if isinstance(request.data, dict) else {}
        item_id, value = data.get("item_id"), data.get("value")
        if not isinstance(item_id, str) or not isinstance(value, bool):
            return Response(
                {"detail": "item_id and a true or false value are required."}, status=400
            )
        try:
            return Response(review.review_feedback(review_id, request.user, item_id, value))
        except review.UnknownReview:
            raise NotFound() from None
        except InvalidFeedback as error:
            return Response({"detail": str(error)}, status=400)


class SkyView(APIView):
    """Sun times and hourly weather for the learner's city, for the background sky."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        return Response(sky_for(request.user))


class HomeView(FrenchLearnerView):
    """GET /api/core/home/, aggregated widget data for Today; French learners only."""

    def get(self, request):
        return Response(build_home(request.user))
