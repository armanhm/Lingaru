from rest_framework.response import Response

from apps.core.views import FrenchLearnerView
from apps.users.models import is_tcf_learner

from .build import build_report


class ReportView(FrenchLearnerView):
    """GET /api/core/report/, the TCF report of a learner who set a target."""

    def get(self, request):
        if not is_tcf_learner(request.user):
            return Response(
                {
                    "detail": "Set a TCF target in Settings to see your report.",
                    "code": "no_target",
                },
                status=404,
            )
        return Response(build_report(request.user))
