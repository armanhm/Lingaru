from django.urls import path

from .views import MistakesByPointView

urlpatterns = [
    path("mistakes/by-point/", MistakesByPointView.as_view(), name="core-mistakes-by-point"),
]
