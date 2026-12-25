from django.urls import path

from . import views

app_name = "exam_prep"

urlpatterns = [
    path("hub/", views.HubView.as_view(), name="hub"),
    path("exercises/", views.ExerciseListView.as_view(), name="exercise-list"),
    path("sessions/start/", views.SessionStartView.as_view(), name="session-start"),
    path("sessions/<int:session_id>/", views.PracticeSessionView.as_view(), name="session-detail"),
    path(
        "sessions/<int:session_id>/respond/",
        views.SessionRespondView.as_view(),
        name="session-respond",
    ),
    path(
        "sessions/<int:session_id>/draft/",
        views.SessionDraftView.as_view(),
        name="session-draft",
    ),
    path(
        "sessions/<int:session_id>/complete/",
        views.SessionCompleteView.as_view(),
        name="session-complete",
    ),
    path(
        "sessions/<int:session_id>/resume/",
        views.SessionResumeView.as_view(),
        name="session-resume",
    ),
    path(
        "sessions/<int:session_id>/pause/",
        views.SessionPauseView.as_view(),
        name="session-pause",
    ),
    path(
        "sessions/<int:session_id>/unpause/",
        views.SessionUnpauseView.as_view(),
        name="session-unpause",
    ),
    path("training/unblock/", views.TrainingUnblockView.as_view(), name="training-unblock"),
    path("sessions/history/", views.SessionHistoryView.as_view(), name="session-history"),
    path(
        "responses/<int:response_id>/grading/",
        views.ResponseGradingView.as_view(),
        name="response-grading",
    ),
    path(
        "responses/<int:response_id>/regrade/",
        views.ResponseRegradeView.as_view(),
        name="response-regrade",
    ),
]
