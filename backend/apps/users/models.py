from django.contrib.auth.models import AbstractUser
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

from apps.users.constants import LANGUAGE_CHOICES


class User(AbstractUser):
    LEVEL_CHOICES = [
        ("A1", "A1 - Beginner"),
        ("A2", "A2 - Elementary"),
        ("B1", "B1 - Intermediate"),
        ("B2", "B2 - Upper Intermediate"),
        ("C1", "C1 - Advanced"),
        ("C2", "C2 - Proficiency"),
    ]

    # Three audience-tailored personas of the same product. Switching mode
    # changes the dashboard, the visible nav items, and (in Phase 2) the
    # visual theme. `mode = None` means "user hasn't been onboarded yet" and
    # triggers the picker on next login. See frontend/src/lib/modeConfig.js
    # for the per-mode nav and landing routes.
    MODE_CHOICES = [
        ("general", "General Learner"),
        ("exam", "Exam Prep (TCF / TEF)"),
        ("agentic", "Agentic, assistant first"),
    ]

    # Self-reported CEFR level. We accept "unsure" so a user who'd rather
    # take a placement test (Phase 4) doesn't have to guess. Distinct from
    # `target_level` (where they want to GET to), this is where they ARE.
    PROFICIENCY_CHOICES = LEVEL_CHOICES + [("unsure", "Pas sûr / placement test")]

    email = models.EmailField(unique=True)
    telegram_id = models.BigIntegerField(unique=True, null=True, blank=True)
    native_language = models.CharField(max_length=10, default="en")
    target_level = models.CharField(max_length=2, choices=LEVEL_CHOICES, default="B2")
    daily_goal_minutes = models.PositiveIntegerField(default=15)
    target_language = models.CharField(
        max_length=8,
        choices=LANGUAGE_CHOICES,
        default="fr",
        help_text=(
            "The language the user is learning. Distinct from native_language "
            "(what they speak natively) and ui_language (the app chrome)."
        ),
    )
    preferences = models.JSONField(default=dict, blank=True)
    city = models.CharField(max_length=120, blank=True)
    city_lat = models.FloatField(null=True, blank=True)
    city_lon = models.FloatField(null=True, blank=True)
    timezone = models.CharField(max_length=64, default="Europe/Paris")
    mode = models.CharField(
        max_length=12,
        choices=MODE_CHOICES,
        null=True,
        blank=True,
        help_text="Audience persona. Null means the user hasn't been onboarded.",
    )
    proficiency_level = models.CharField(
        max_length=8,
        choices=PROFICIENCY_CHOICES,
        null=True,
        blank=True,
        help_text="Self-reported CEFR level. Distinct from target_level.",
    )
    UI_LANGUAGE_CHOICES = [
        ("en", "English"),
        ("fr", "Français"),
    ]
    ui_language = models.CharField(
        max_length=4,
        choices=UI_LANGUAGE_CHOICES,
        null=True,
        blank=True,
        help_text=(
            "Language for the app chrome (nav, settings, buttons). Distinct "
            "from native_language (the language the user thinks in) and from "
            "target_language (the language being learned). Null means: detect "
            "from the browser on first load."
        ),
    )

    tcf_target_nclc = models.PositiveSmallIntegerField(
        null=True,
        blank=True,
        validators=[MinValueValidator(4), MaxValueValidator(10)],
        help_text="Target NCLC level (4 to 10) for the TCF. Null means no TCF target.",
    )
    tcf_exam_date = models.DateField(null=True, blank=True)
    correct_chat_messages = models.BooleanField(
        default=True,
        help_text="Check the learner's own chat messages and keep their corrections.",
    )

    class Meta:
        db_table = "users"

    def __str__(self):
        return self.username

    def save(self, *args, **kwargs):
        """Never brings a deleted account back.

        Django turns an UPDATE that finds no row into an INSERT, so a request that
        loaded the learner just before the account was deleted would write it again.
        A row that came from the database is only ever updated: when it is gone,
        this raises User.NotUpdated.
        """
        known = self.pk is not None and not self._state.adding
        if known and not args and not kwargs.get("force_insert"):
            kwargs["force_update"] = True
        super().save(*args, **kwargs)


class LeftoverFile(models.Model):
    """A learner's file that is to be deleted (leftover_files.py).

    Its name is written in the transaction that deletes the rows, so it is never
    forgotten, and goes once the file is gone.
    """

    name = models.CharField(max_length=500, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    tries = models.PositiveIntegerField(default=0)
    # The type of the last error, never its text (it holds the path).
    last_error = models.CharField(max_length=100, blank=True, default="")

    class Meta:
        db_table = "users_leftover_files"

    def __str__(self):
        return f"Leftover file {self.pk}"


def is_tcf_learner(user) -> bool:
    """True when the user learns French and has set a TCF target."""
    return user.target_language == "fr" and user.tcf_target_nclc is not None
