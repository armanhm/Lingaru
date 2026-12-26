from django.urls import path

from . import views

urlpatterns = [
    path("", views.PlanView.as_view(), name="coach"),
]
