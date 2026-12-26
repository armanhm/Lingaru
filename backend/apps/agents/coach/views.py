"""The addresses of the led grammar session, for learners of French (/api/agents/coach/)."""

from django.http import Http404
from django.utils import timezone
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.agents.models import Agent

from .points import LANGUAGE, Choice, choices, needs_check

COACH_SLUG = "grammar-coach"
OTHERS = 3


def choice_body(choice: Choice) -> dict:
    return {
        "slug": choice.topic.slug,
        "title": choice.topic.title,
        "cefr_level": choice.topic.cefr_level,
        "why": choice.why,
        "times": choice.times,
    }


class CoachView(APIView):
    """404 for a learner of another language, and when the agent is switched off."""

    permission_classes = (permissions.IsAuthenticated,)

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if request.user.target_language != LANGUAGE:
            raise Http404
        self.agent = Agent.objects.filter(slug=COACH_SLUG, is_active=True).first()
        if self.agent is None:
            raise Http404


class PlanView(CoachView):
    """GET: where to begin. Creates nothing and asks no AI."""

    def get(self, request):
        found = [choice_body(c) for c in choices(request.user, timezone.now(), 1 + OTHERS)]
        check = bool(found) and needs_check(request.user)
        point = None if check or not found else found.pop(0)
        return Response({"check": check, "point": point, "others": found[:OTHERS], "open": None})
