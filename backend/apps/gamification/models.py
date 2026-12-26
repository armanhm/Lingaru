from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.users.constants import LANGUAGE_CHOICES


class UserStats(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="stats",
    )
    total_xp = models.PositiveIntegerField(default=0)
    level = models.PositiveIntegerField(default=0)
    current_streak = models.PositiveIntegerField(default=0)
    longest_streak = models.PositiveIntegerField(default=0)
    streak_freeze_available = models.BooleanField(default=False)
    last_active_date = models.DateField(null=True, blank=True)

    class Meta:
        db_table = "gamification_user_stats"
        verbose_name_plural = "User stats"
        indexes = [
            # Leaderboard order (-total_xp, user_id) and the rank count (total_xp > n).
            models.Index(fields=["-total_xp", "user"], name="stats_xp_user_idx"),
        ]

    def __str__(self):
        return f"{self.user.username}, {self.total_xp} XP (level {self.level})"


class XPTransaction(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="xp_transactions",
    )
    activity_type = models.CharField(max_length=50)
    xp_amount = models.PositiveIntegerField()
    source_id = models.CharField(max_length=100, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "gamification_xp_transactions"
        ordering = ["-created_at"]
        indexes = [
            # XP history and the weekly insights: one learner's newest first.
            models.Index(fields=["user", "-created_at"], name="xp_user_created_idx"),
        ]
        constraints = [
            # source_id is the idempotency key: one award per (user, activity, unit).
            # Awards without a source_id are repeatable by design.
            models.UniqueConstraint(
                fields=["user", "activity_type", "source_id"],
                condition=models.Q(source_id__isnull=False),
                name="unique_xp_award_per_source",
            ),
        ]

    def __str__(self):
        return f"{self.user.username} +{self.xp_amount} XP ({self.activity_type})"


class Badge(models.Model):
    name = models.CharField(max_length=100, unique=True)
    description = models.TextField()
    icon = models.CharField(max_length=50)
    criteria_type = models.CharField(max_length=50)
    criteria_value = models.PositiveIntegerField()

    class Meta:
        db_table = "gamification_badges"

    def __str__(self):
        return self.name


class UserBadge(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="earned_badges",
    )
    badge = models.ForeignKey(
        Badge,
        on_delete=models.CASCADE,
        related_name="holders",
    )
    earned_at = models.DateTimeField(auto_now_add=True)
    # When the learner was told; None until the app has shown it.
    announced_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "gamification_user_badges"
        constraints = [
            models.UniqueConstraint(
                fields=["user", "badge"],
                name="unique_user_badge",
            ),
        ]

    def __str__(self):
        return f"{self.user.username}, {self.badge.name}"


class MiniGameResult(models.Model):
    """The learner's last round of one mini-game, in one target language.

    One row per (user, game, language), replaced by each round's end (the
    score request the game sends anyway), so the games hub reads every game's
    last result in one query and the table never grows past a row per game.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="mini_game_results",
    )
    game = models.CharField(max_length=32)
    language = models.CharField(max_length=8, choices=LANGUAGE_CHOICES, default="fr")
    score = models.PositiveIntegerField()
    total = models.PositiveIntegerField()
    # Match pairs' moves for the round; None for the other games.
    moves = models.PositiveIntegerField(null=True, blank=True)
    played_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "gamification_mini_game_results"
        constraints = [
            models.UniqueConstraint(
                fields=["user", "language", "game"],
                name="unique_mini_game_result",
            ),
        ]

    def __str__(self):
        return f"{self.user.username} {self.game}: {self.score}/{self.total}"
