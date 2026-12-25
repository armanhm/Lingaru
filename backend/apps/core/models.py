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
        ("core_review", "Review"),
        ("core_followup", "Follow-up practice"),
        ("core_write", "Daily writing"),
        ("core_speak", "Daily speaking"),
        ("core_chat", "Chat correction"),
        ("mini_game", "Mini-game"),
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
    # The one of `points` a question of a session, a review or a follow-up asked about;
    # null for other exercises and for answers from before the memory model.
    tested = models.ForeignKey(
        MapPoint, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    # True when the learner answered after asking for a hint in a follow-up.
    helped = models.BooleanField(default=False)
    # The CEFR level an answer was judged at (writing and speaking); blank when not set.
    level = models.CharField(max_length=2, blank=True, default="", choices=MapPoint.CEFR_CHOICES)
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
    practice = models.JSONField(default=list)
    examples = models.JSONField(default=list, blank=True)
    targets = models.ManyToManyField(MapPoint, blank=True, related_name="daily_sessions")
    # Why each target was chosen, by point key, saved when the session is built
    # ("came_back", "due", "weak", "new_word" or "new_trap").
    target_reasons = models.JSONField(default=dict, blank=True)
    # Frozen personalized Word or Trap of the day, chosen when the session is built.
    daily_pick = models.JSONField(null=True, blank=True)
    steps = models.JSONField(default=list)
    returning_mistakes = models.PositiveSmallIntegerField(default=0)
    answers = models.JSONField(default=dict, blank=True)
    feedback = models.JSONField(default=dict, blank=True)
    settled = models.BooleanField(default=False)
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


class PracticeAnswer(models.Model):
    """A learner's writing or speaking answer to a morning session item, and its marking."""

    KIND_CHOICES = [("write", "Write"), ("speak", "Speak")]
    STATUS_CHOICES = [("pending", "Pending"), ("marked", "Marked"), ("skipped", "Skipped")]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="practice_answers",
    )
    session = models.ForeignKey(
        DailySession,
        on_delete=models.CASCADE,
        related_name="practice_answers",
    )
    item_id = models.CharField(max_length=8)
    kind = models.CharField(max_length=5, choices=KIND_CHOICES)
    given = models.TextField(blank=True)
    status = models.CharField(max_length=8, choices=STATUS_CHOICES, default="pending")
    result = models.JSONField(default=dict, blank=True)
    tries = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(default=timezone.now)
    marked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "core_practice_answers"
        constraints = [
            models.UniqueConstraint(
                fields=["session", "item_id"],
                name="core_practice_session_item_unique",
            ),
        ]
        indexes = [
            models.Index(fields=["status", "created_at"], name="core_practice_status_idx"),
        ]

    def __str__(self):
        return f"{self.session_id}:{self.item_id}"


class LearnerPointState(models.Model):
    """What the app knows about one learner and one map point, updated on every answer.

    A word or a trap a session asked about comes back by the memory model: `stability` and
    `difficulty` are what it knows, `memory_day` is the session day of the last answer that
    moved them. Until then, and for grammar always, SM-2 decides. `repetitions` and
    `interval_days` follow whichever does; `ease` is SM-2's alone.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="point_states",
    )
    point = models.ForeignKey(MapPoint, on_delete=models.CASCADE, related_name="learner_states")
    attempts = models.PositiveIntegerField(default=0)
    correct = models.PositiveIntegerField(default=0)
    mistake_weight = models.FloatField(default=0.0)
    strength = models.FloatField(default=0.5)
    last_practised_at = models.DateTimeField(null=True, blank=True)
    last_mistake_at = models.DateTimeField(null=True, blank=True)
    due_at = models.DateTimeField(null=True, blank=True)
    cooldown_until = models.DateTimeField(null=True, blank=True)
    repetitions = models.PositiveIntegerField(default=0)
    ease = models.FloatField(default=2.5)
    interval_days = models.PositiveIntegerField(default=1)
    stability = models.FloatField(null=True, blank=True)
    difficulty = models.FloatField(null=True, blank=True)
    memory_day = models.DateField(null=True, blank=True)
    # When the point went from SM-2 to the model by migration, so that a rebuild does the same.
    converted_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "core_learner_point_states"
        constraints = [
            models.UniqueConstraint(fields=["user", "point"], name="core_state_user_point_unique"),
        ]

    def __str__(self):
        return f"{self.user_id}:{self.point_id}"


class LearnerProfile(models.Model):
    """Per-learner settings the nightly builder reads."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="learner_profile",
    )
    level_offset = models.SmallIntegerField(default=0)
    pending_signal = models.SmallIntegerField(default=0)
    interests_set = models.BooleanField(default=False)
    # Any GET /api/core/today/ (the dashboard widget or the Today page); decides "active".
    last_seen_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "core_learner_profiles"


class TopicInterest(models.Model):
    """How much a learner likes one news topic."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="topic_interests",
    )
    topic = models.CharField(max_length=12)
    weight = models.FloatField()
    picked = models.BooleanField(default=False)

    class Meta:
        db_table = "core_topic_interests"
        constraints = [
            models.UniqueConstraint(
                fields=["user", "topic"], name="core_interest_user_topic_unique"
            ),
        ]


class Trap(models.Model):
    """An English-to-French trap: a false friend, a structure or a confusable pair."""

    KIND_CHOICES = [
        ("false_friend", "False friend"),
        ("structure", "Structure"),
        ("confusable", "Confusable"),
    ]

    point = models.OneToOneField(MapPoint, on_delete=models.CASCADE, related_name="trap")
    trap_kind = models.CharField(max_length=15, choices=KIND_CHOICES)
    title = models.CharField(max_length=300)
    explanation = models.TextField()
    pairs = models.JSONField(default=list)
    questions = models.JSONField(default=list)
    active = models.BooleanField(default=True)

    class Meta:
        db_table = "core_traps"

    def __str__(self):
        return self.point.key


class ReviewSession(models.Model):
    """A review the learner started from Today: due points (or their weakest), no AI."""

    MODE_CHOICES = [("due", "Due"), ("weakest", "Weakest")]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="review_sessions",
    )
    date = models.DateField()  # the learner's session day (from 03:00 local)
    mode = models.CharField(max_length=10, choices=MODE_CHOICES)
    items = models.JSONField(default=list)
    answers = models.JSONField(default=dict, blank=True)
    feedback = models.JSONField(default=dict, blank=True)
    steps = models.JSONField(default=list)
    # How many due points a question existed for when a due review was built; the
    # review holds at most 8 of them. Empty for a review of the weakest points.
    due_found = models.PositiveIntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "core_review_sessions"
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["user", "date"], name="core_review_user_date_idx")]

    def __str__(self):
        return f"{self.user_id}:{self.date}:{self.pk}"


class FollowUp(models.Model):
    """A learner's question about a Today or review session, and the AI's answer.

    Exactly one of daily_session / review_session is set. `steps` is a list of
    {"tool": str, "arg": str, "done": bool}, each entry optionally with "count": int.
    `practice` items are {"id", "kind": "mcq", "prompt", "options", "correct", "explanation"}.
    """

    KIND_CHOICES = [("ask", "Ask"), ("more", "More")]
    STATUS_CHOICES = [
        ("pending", "Pending"),
        ("running", "Running"),
        ("done", "Done"),
        ("failed", "Failed"),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="followups",
    )
    daily_session = models.ForeignKey(
        DailySession,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="followups",
    )
    review_session = models.ForeignKey(
        ReviewSession,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="followups",
    )
    item_id = models.CharField(max_length=40, blank=True)  # empty = the text
    kind = models.CharField(max_length=8, choices=KIND_CHOICES)
    question = models.TextField()
    hint = models.BooleanField(default=False)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="pending")
    steps = models.JSONField(default=list, blank=True)
    answer = models.TextField(blank=True)
    blocks = models.JSONField(default=list, blank=True)
    practice = models.JSONField(default=list, blank=True)
    practice_answers = models.JSONField(default=dict, blank=True)
    ai_calls = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "core_followups"
        ordering = ["created_at"]
        indexes = [models.Index(fields=["user", "created_at"], name="core_followup_user_idx")]
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(daily_session__isnull=False, review_session__isnull=True)
                    | models.Q(daily_session__isnull=True, review_session__isnull=False)
                ),
                name="core_followup_one_session",
            ),
        ]

    def __str__(self):
        return f"{self.user_id}:{self.status}:{self.pk}"
