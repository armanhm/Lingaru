"""The addresses of the led grammar session, for learners of French (/api/agents/coach/)."""

from django.contrib.auth import get_user_model
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import permissions, serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.agents.models import Agent, CoachRound, CoachSession
from apps.grammar.models import GrammarAnswer
from apps.grammar.reopen import topic_body

from . import sessions
from .points import LANGUAGE, choices, coach_topics, needs_check


class StartSerializer(serializers.Serializer):
    # Null is the check. It must be said: a request without it starts nothing.
    topic = serializers.CharField(allow_null=True, max_length=200)


class TopicSerializer(serializers.Serializer):
    topic = serializers.CharField(max_length=200)


class ReasonSerializer(serializers.Serializer):
    item_id = serializers.IntegerField(min_value=1, max_value=2**63 - 1)


# What was asked about is not there, or went while the AI was writing.
GONE = (
    CoachSession.DoesNotExist,
    CoachRound.DoesNotExist,
    GrammarAnswer.DoesNotExist,
    get_user_model().DoesNotExist,
)


class CoachView(APIView):
    """404 for a learner of another language, when the agent is switched off, and for a
    session that is not the learner's own."""

    permission_classes = (permissions.IsAuthenticated,)

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if request.user.target_language != LANGUAGE:
            raise Http404
        if not Agent.objects.filter(slug=sessions.COACH_SLUG, is_active=True).exists():
            raise Http404

    def handle_exception(self, exc):
        if isinstance(exc, sessions.CannotGoOn):
            return Response({"code": exc.code}, status=status.HTTP_409_CONFLICT)
        return super().handle_exception(Http404() if isinstance(exc, GONE) else exc)

    def session(self, conversation_id):
        coach = sessions.find(self.request.user, conversation_id)
        if coach is None:
            raise Http404
        return coach

    def topic(self, serializer_class):
        """The topic the request names, or None where that is allowed."""
        serializer = serializer_class(data=self.request.data)
        serializer.is_valid(raise_exception=True)
        slug = serializer.validated_data["topic"]
        return None if slug is None else get_object_or_404(coach_topics(), slug=slug)

    def answer(self, conversation_id, *, new=False):
        """The session read again: another tab may have changed it since."""
        return Response(
            sessions.body(self.session(conversation_id)),
            status=status.HTTP_201_CREATED if new else status.HTTP_200_OK,
        )


class PlanView(CoachView):
    """GET: where to begin; it creates nothing and asks no AI. POST: begin there."""

    def get(self, request):
        now = timezone.now()
        found = choices(request.user, now, 1 + sessions.OTHERS)
        check = bool(found) and needs_check(request.user)
        plan = sessions.next_body(found)
        if check:
            others = [sessions.choice_body(choice) for choice in found[: sessions.OTHERS]]
            plan = {"point": None, "others": others}
        coach = sessions.open_session(request.user, now)
        begun = coach and {
            "conversation_id": coach.conversation_id,
            "topic": topic_body(coach),
        }
        return Response({"check": check, **plan, "open": begun})

    def post(self, request):
        coach, new = sessions.start(request.user, self.topic(StartSerializer))
        return self.answer(coach.conversation_id, new=new)


class SessionView(CoachView):
    """GET: a session at the place it was left."""

    def get(self, request, conversation_id):
        sessions.make_ready(self.session(conversation_id))
        return self.answer(conversation_id)


class RoundView(CoachView):
    """POST: a round of questions on the session's topic; an open one goes on."""

    def post(self, request, conversation_id):
        _, new = sessions.new_round(self.session(conversation_id))
        return self.answer(conversation_id, new=new)


class TopicView(CoachView):
    """POST: go on with another point in the same session."""

    def post(self, request, conversation_id):
        coach = self.session(conversation_id)
        sessions.change_topic(coach, self.topic(TopicSerializer))
        return self.answer(conversation_id)


class ReasonView(CoachView):
    """POST: the coach's reason after a wrong answer of this session, null when it has none."""

    def post(self, request, conversation_id):
        coach = self.session(conversation_id)
        serializer = ReasonSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(
            {"reason": sessions.reason_for(coach, serializer.validated_data["item_id"])}
        )
