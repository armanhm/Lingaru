"""The follow-up API: ask, read, list a session's follow-ups, answer a practice question."""

from django.db import transaction
from rest_framework.exceptions import NotFound
from rest_framework.response import Response

from apps.core.attempts import record_attempt
from apps.core.models import DailySession, FollowUp, MapPoint, ReviewSession
from apps.core.serializers import hidden_words
from apps.core.sessions.today import check_answer
from apps.core.tasks import run_followup_task
from apps.core.views import MAX_ID, FrenchLearnerView
from apps.gamification.services import safe_check_streak

from .limits import DAILY_LIMIT, QUESTION_MAX, remaining_today, running
from .prompts import MORE_REQUEST
from .serializers import followup_payload

SESSION_MODELS = {"daily": DailySession, "review": ReviewSession}


def _bad(detail):
    return Response({"detail": detail}, status=400)


def _session_ref(kind, raw_id):
    """The session model and a valid id, or NotFound when the id cannot be a session."""
    model = SESSION_MODELS.get(kind)
    if model is None:
        return None, None
    if not isinstance(raw_id, int) or isinstance(raw_id, bool) or not 1 <= raw_id <= MAX_ID:
        return model, None
    return model, raw_id


def _field(kind):
    return "daily_session" if kind == "daily" else "review_session"


class FollowUpsView(FrenchLearnerView):
    """POST /api/core/followups/ starts a follow-up; GET ?session_kind=&session_id= lists them."""

    def post(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        kind = data.get("kind")
        session_kind = data.get("session_kind")
        item_id = data.get("item_id")
        question = data.get("question")
        model, session_id = _session_ref(session_kind, data.get("session_id"))
        if model is None or kind not in ("ask", "more"):
            return _bad("session_kind, session_id and kind are required.")
        if item_id is not None and not isinstance(item_id, str):
            return _bad("item_id must be a string or null.")
        item_id = item_id or ""
        if kind == "ask":
            if not isinstance(question, str) or not 1 <= len(question.strip()) <= QUESTION_MAX:
                return _bad(f"question must be 1 to {QUESTION_MAX} characters.")
            question = question.strip()
        else:
            if not item_id:
                return _bad("more needs a question to anchor on.")
            question = MORE_REQUEST
        if session_id is None:
            raise NotFound()

        with transaction.atomic():
            # The answer paths take this lock too, so a hint and an answer cannot race.
            session = model.objects.select_for_update().filter(pk=session_id, user=request.user)
            session = session.first()
            if session is None:
                raise NotFound()
            hint = False
            if item_id:
                if not any(i.get("id") == item_id for i in session.items):
                    raise NotFound()
                hint = item_id not in (session.answers or {})
            if running(request.user) is not None:
                return Response(
                    {
                        "detail": "A follow-up is already running. Wait for it to finish.",
                        "code": "running",
                    },
                    status=429,
                )
            if remaining_today(request.user) <= 0:
                return Response(
                    {
                        "detail": f"You have used your {DAILY_LIMIT} follow-ups for today.",
                        "code": "daily_limit",
                    },
                    status=429,
                )
            followup = FollowUp.objects.create(
                user=request.user,
                item_id=item_id,
                kind=kind,
                question=question,
                hint=hint,
                **{_field(session_kind): session},
            )
            transaction.on_commit(lambda: run_followup_task.delay(followup.id))
        # An eager task may have run already: reply with the row as it is now.
        followup.refresh_from_db()
        return Response(followup_payload(followup, session=session), status=201)

    def get(self, request):
        model, session_id = _session_ref(
            request.query_params.get("session_kind"),
            _int(request.query_params.get("session_id")),
        )
        if model is None or "session_id" not in request.query_params:
            return _bad("session_kind and session_id are required.")
        session = None
        if session_id is not None:
            session = model.objects.filter(pk=session_id, user=request.user).first()
        if session is None:
            raise NotFound()
        kind = request.query_params["session_kind"]
        remaining = remaining_today(request.user)
        hidden = hidden_words(session)
        rows = FollowUp.objects.filter(
            user=request.user, **{f"{_field(kind)}_id": session_id}
        ).order_by("created_at", "id")
        payloads = [followup_payload(f, remaining, session, hidden) for f in rows]
        return Response({"followups": payloads, "remaining": remaining})


def _int(raw):
    try:
        return int(raw)
    except (TypeError, ValueError):
        return None


class FollowUpDetailView(FrenchLearnerView):
    """GET /api/core/followups/<id>/, one of the learner's follow-ups."""

    def get(self, request, followup_id):
        found = FollowUp.objects.filter(pk=followup_id, user=request.user).first()
        if found is None:
            raise NotFound()
        return Response(followup_payload(found))


class FollowUpAnswerView(FrenchLearnerView):
    """POST /api/core/followups/<id>/answer/ {"number", "answer"}, one practice question."""

    def post(self, request, followup_id):
        data = request.data if isinstance(request.data, dict) else {}
        number, given = data.get("number"), data.get("answer")
        if not isinstance(number, str) or not isinstance(given, str) or not given.strip():
            return _bad("number and answer are required.")
        with transaction.atomic():
            followup = (
                FollowUp.objects.select_for_update()
                .filter(pk=followup_id, user=request.user, status="done")
                .first()
            )
            if followup is None:
                raise NotFound()
            item = next((p for p in followup.practice if str(p.get("id")) == number), None)
            if item is None:
                raise NotFound()
            stored = (followup.practice_answers or {}).get(number)
            if stored is None:
                stored = self._record(request.user, followup, item, number, given)
                if stored is None:
                    return _bad("That is not a valid answer for this question.")
        return Response(
            {
                "correct": stored["correct"],
                "expected": stored["expected"],
                "explanation": stored["explanation"],
            }
        )

    def _record(self, user, followup, item, number, given):
        is_correct = check_answer(item, given)
        if is_correct is None:
            return None
        result = {
            "given": given,
            "correct": is_correct,
            "expected": item["correct"],
            "explanation": item.get("explanation", ""),
        }
        session = followup.daily_session or followup.review_session
        anchor = next((i for i in session.items if i.get("id") == followup.item_id), {})
        record_attempt(
            user,
            source="core_followup",
            source_ref=f"followup:{followup.id}:{number}",
            skill="structures",
            is_correct=is_correct,
            score=1.0 if is_correct else 0.0,
            prompt=item["prompt"],
            user_answer=given,
            expected_answer=str(item["correct"]),
            points=MapPoint.objects.filter(key__in=anchor.get("points") or []),
        )
        followup.practice_answers = {**(followup.practice_answers or {}), number: result}
        followup.save(update_fields=["practice_answers"])
        safe_check_streak(user)
        return result
