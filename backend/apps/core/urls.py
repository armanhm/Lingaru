from django.urls import path

from .followups.views import FollowUpAnswerView, FollowUpDetailView, FollowUpsView
from .report.views import ReportView
from .views import (
    HomeView,
    InterestsView,
    MistakesByPointView,
    ReviewAnswerView,
    ReviewDetailView,
    ReviewFeedbackView,
    ReviewView,
    SkyView,
    TodayAnswerView,
    TodayFeedbackView,
    TodayPracticeDetailView,
    TodayPracticeView,
    TodayView,
)

urlpatterns = [
    path("home/", HomeView.as_view(), name="core-home"),
    path("mistakes/by-point/", MistakesByPointView.as_view(), name="core-mistakes-by-point"),
    path("today/", TodayView.as_view(), name="core-today"),
    path("today/answer/", TodayAnswerView.as_view(), name="core-today-answer"),
    path("today/practice/", TodayPracticeView.as_view(), name="core-today-practice"),
    path(
        "today/practice/<int:answer_id>/",
        TodayPracticeDetailView.as_view(),
        name="core-today-practice-detail",
    ),
    path("today/feedback/", TodayFeedbackView.as_view(), name="core-today-feedback"),
    path("review/", ReviewView.as_view(), name="core-review"),
    path("review/<int:review_id>/", ReviewDetailView.as_view(), name="core-review-detail"),
    path("review/<int:review_id>/answer/", ReviewAnswerView.as_view(), name="core-review-answer"),
    path(
        "review/<int:review_id>/feedback/",
        ReviewFeedbackView.as_view(),
        name="core-review-feedback",
    ),
    path("followups/", FollowUpsView.as_view(), name="core-followups"),
    path("followups/<int:followup_id>/", FollowUpDetailView.as_view(), name="core-followup"),
    path(
        "followups/<int:followup_id>/answer/",
        FollowUpAnswerView.as_view(),
        name="core-followup-answer",
    ),
    path("report/", ReportView.as_view(), name="core-report"),
    path("sky/", SkyView.as_view(), name="core-sky"),
    path("interests/", InterestsView.as_view(), name="core-interests"),
]
