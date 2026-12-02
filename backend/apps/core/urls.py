from django.urls import path

from .views import (
    InterestsView,
    MistakesByPointView,
    ReviewAnswerView,
    ReviewDetailView,
    ReviewFeedbackView,
    ReviewView,
    TodayAnswerView,
    TodayFeedbackView,
    TodayView,
)

urlpatterns = [
    path("mistakes/by-point/", MistakesByPointView.as_view(), name="core-mistakes-by-point"),
    path("today/", TodayView.as_view(), name="core-today"),
    path("today/answer/", TodayAnswerView.as_view(), name="core-today-answer"),
    path("today/feedback/", TodayFeedbackView.as_view(), name="core-today-feedback"),
    path("review/", ReviewView.as_view(), name="core-review"),
    path("review/<int:review_id>/", ReviewDetailView.as_view(), name="core-review-detail"),
    path("review/<int:review_id>/answer/", ReviewAnswerView.as_view(), name="core-review-answer"),
    path(
        "review/<int:review_id>/feedback/",
        ReviewFeedbackView.as_view(),
        name="core-review-feedback",
    ),
    path("interests/", InterestsView.as_view(), name="core-interests"),
]
