from django.urls import path

from .views import (
    InterestsView,
    MistakesByPointView,
    TodayAnswerView,
    TodayFeedbackView,
    TodayView,
)

urlpatterns = [
    path("mistakes/by-point/", MistakesByPointView.as_view(), name="core-mistakes-by-point"),
    path("today/", TodayView.as_view(), name="core-today"),
    path("today/answer/", TodayAnswerView.as_view(), name="core-today-answer"),
    path("today/feedback/", TodayFeedbackView.as_view(), name="core-today-feedback"),
    path("interests/", InterestsView.as_view(), name="core-interests"),
]
