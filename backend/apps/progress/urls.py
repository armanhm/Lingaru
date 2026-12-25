from django.urls import path

from . import views

app_name = "progress"

urlpatterns = [
    path("srs/due/", views.SRSDueCardsView.as_view(), name="srs-due"),
    path("srs/review/", views.SRSReviewView.as_view(), name="srs-review"),
    path("srs/undo/", views.SRSUndoView.as_view(), name="srs-undo"),
    path("srs/cards/", views.SRSCardCreateView.as_view(), name="srs-card-create"),
    path("srs/cards/saved/", views.SRSSavedWordsView.as_view(), name="srs-cards-saved"),
    path("srs/words/", views.KnownWordsView.as_view(), name="srs-words"),
    path("mistakes/", views.MistakeListView.as_view(), name="mistake-list"),
    path(
        "mistakes/reviewed/", views.MistakeMarkReviewedView.as_view(), name="mistake-mark-reviewed"
    ),
    path("conjugation/check/", views.ConjugationCheckView.as_view(), name="conjugation-check"),
    path("conjugation/verbs/", views.ConjugationListView.as_view(), name="conjugation-verbs"),
    path(
        "lessons/<int:lesson_id>/complete/",
        views.LessonCompleteView.as_view(),
        name="lesson-complete",
    ),
    path("topics/<int:topic_id>/", views.TopicProgressView.as_view(), name="topic-progress"),
]
