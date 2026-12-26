from django.urls import path

from . import views

app_name = "assistant"

urlpatterns = [
    path("chat/", views.ChatView.as_view(), name="chat"),
    path("image-query/", views.ImageQueryView.as_view(), name="image-query"),
    path("voice-chat/", views.VoiceChatView.as_view(), name="voice-chat"),
    path("level/", views.LevelView.as_view(), name="level"),
    path("sends/<str:key>/", views.SendStateView.as_view(), name="send-state"),
    path("conversations/", views.ConversationListView.as_view(), name="conversation-list"),
    path(
        "conversations/<int:pk>/",
        views.ConversationDetailView.as_view(),
        name="conversation-detail",
    ),
    path(
        "messages/<int:pk>/corrections/",
        views.MessageCorrectionsView.as_view(),
        name="message-corrections",
    ),
    path(
        "messages/<int:pk>/corrections/<str:cid>/",
        views.CorrectionDetailView.as_view(),
        name="message-correction",
    ),
]
