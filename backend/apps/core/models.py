from django.conf import settings
from django.db import models
from django.utils import timezone


class MapPoint(models.Model):
    """One thing there is to learn: a theme, a grammar topic, a word or a trap."""

    KIND_CHOICES = [
        ("theme", "Theme"),
        ("grammar", "Grammar"),
        ("word", "Word"),
        ("trap", "Trap"),
    ]
    CEFR_CHOICES = [(lvl, lvl) for lvl in ("A1", "A2", "B1", "B2", "C1", "C2")]

    kind = models.CharField(max_length=10, choices=KIND_CHOICES)
    key = models.CharField(max_length=200, unique=True)
    label_fr = models.CharField(max_length=300)
    label_en = models.CharField(max_length=300, blank=True)
    cefr_level = models.CharField(max_length=2, blank=True, choices=CEFR_CHOICES)
    tcf_weight = models.FloatField(default=1.0)
    frequency_rank = models.PositiveIntegerField(null=True, blank=True)
    topic = models.ForeignKey(
        "content.Topic",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="map_points",
    )
    grammar_topic = models.ForeignKey(
        "grammar.GrammarTopic",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="map_points",
    )
    themes = models.ManyToManyField("self", symmetrical=False, blank=True, related_name="members")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "core_map_points"
        ordering = ["kind", "key"]

    def __str__(self):
        return self.key


class Attempt(models.Model):
    """A single practice attempt by a user, from any exercise."""

    SOURCE_CHOICES = [
        ("lesson_quiz", "Lesson quiz"),
        ("conjugation", "Conjugation"),
        ("grammar_drill", "Grammar drill"),
        ("flashcard", "Flashcard"),
        ("dictation", "Dictation"),
        ("pronunciation", "Pronunciation"),
        ("exam", "Exam"),
        ("core_session", "Daily session"),
    ]
    SKILL_CHOICES = [
        ("listening", "Listening"),
        ("reading", "Reading"),
        ("writing", "Writing"),
        ("speaking", "Speaking"),
        ("structures", "Structures"),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="attempts",
    )
    source = models.CharField(max_length=20, choices=SOURCE_CHOICES)
    source_ref = models.CharField(max_length=120)
    skill = models.CharField(max_length=12, choices=SKILL_CHOICES)
    is_correct = models.BooleanField(null=True, blank=True)
    score = models.FloatField(null=True, blank=True)
    prompt = models.TextField(blank=True)
    user_answer = models.TextField(blank=True)
    expected_answer = models.TextField(blank=True)
    points = models.ManyToManyField(MapPoint, blank=True, related_name="attempts")
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        db_table = "core_attempts"
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["source", "source_ref"],
                name="core_attempt_source_ref_unique",
            ),
        ]
        indexes = [
            models.Index(
                fields=["user", "is_correct", "created_at"],
                name="core_attempt_user_ok_idx",
            ),
        ]

    def __str__(self):
        return f"{self.source}:{self.source_ref}"


class DailySession(models.Model):
    """One nightly session for one learner and one local date."""

    STATUS_CHOICES = [("full", "Full"), ("fallback", "Fallback")]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="daily_sessions",
    )
    date = models.DateField()
    status = models.CharField(max_length=10, choices=STATUS_CHOICES)
    article = models.ForeignKey(
        "discover.DiscoverCard",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="daily_sessions",
    )
    weather = models.JSONField(null=True, blank=True)
    items = models.JSONField(default=list)
    examples = models.JSONField(default=list, blank=True)
    targets = models.ManyToManyField(MapPoint, blank=True, related_name="daily_sessions")
    steps = models.JSONField(default=list)
    returning_mistakes = models.PositiveSmallIntegerField(default=0)
    answers = models.JSONField(default=dict, blank=True)
    built_at = models.DateTimeField(auto_now_add=True)
    last_opened_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "core_daily_sessions"
        ordering = ["-date"]
        constraints = [
            models.UniqueConstraint(fields=["user", "date"], name="core_session_user_date_unique"),
        ]

    def __str__(self):
        return f"{self.user_id}:{self.date}"
