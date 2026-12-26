from django.urls import include, path

from . import views

app_name = "agents"

urlpatterns = [
    path("", views.AgentListView.as_view(), name="list"),
    # Before the slugs, which would take "coach" for one.
    path("coach/", include("apps.agents.coach.urls")),
    path("<slug:slug>/", views.AgentDetailView.as_view(), name="detail"),
    path("<slug:slug>/start/", views.AgentStartRunView.as_view(), name="start"),
    path("<slug:slug>/runs/", views.AgentRunsView.as_view(), name="runs"),
]
