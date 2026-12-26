from django.urls import path

from . import views

urlpatterns = [
    path("", views.PlanView.as_view(), name="coach"),
    path("<int:conversation_id>/", views.SessionView.as_view(), name="coach-session"),
    path("<int:conversation_id>/round/", views.RoundView.as_view(), name="coach-round"),
    path("<int:conversation_id>/topic/", views.TopicView.as_view(), name="coach-topic"),
    path("<int:conversation_id>/reason/", views.ReasonView.as_view(), name="coach-reason"),
]
