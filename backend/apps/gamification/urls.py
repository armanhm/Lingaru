from django.urls import path

from . import views

app_name = "gamification"

urlpatterns = [
    path("stats/", views.StatsView.as_view(), name="stats"),
    path("badges/", views.BadgesView.as_view(), name="badges"),
    path("badges/new/", views.NewBadgesView.as_view(), name="new-badges"),
    path("badges/announced/", views.AnnouncedBadgesView.as_view(), name="announced-badges"),
    path("leaderboard/", views.LeaderboardView.as_view(), name="leaderboard"),
    path("history/", views.HistoryView.as_view(), name="history"),
    path("trend/", views.TrendReportView.as_view(), name="trend"),
    path("mini-game/score/", views.MiniGameScoreView.as_view(), name="mini-game-score"),
    path("mini-game/results/", views.MiniGameResultsView.as_view(), name="mini-game-results"),
]
