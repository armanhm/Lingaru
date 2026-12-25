from django.conf import settings
from django.db import models

from apps.users.constants import LANGUAGE_CHOICES

SECTION_CHOICES = [
    ("CO", "Compréhension orale"),
    ("CE", "Compréhension écrite"),
    ("EE", "Expression écrite"),
    ("EO", "Expression orale"),
]

CEFR_CHOICES = [
    ("A1", "A1, Beginner"),
    ("A2", "A2, Elementary"),
    ("B1", "B1, Intermediate"),
    ("B2", "B2, Upper Intermediate"),
    ("C1", "C1, Advanced"),
    ("C2", "C2, Proficiency"),
]

MODE_CHOICES = [
    ("practice", "Practice"),
    ("mock", "Mock Exam"),
]


class ExamExercise(models.Model):
    """A single exam exercise, text passage + questions (CE/CO) or writing/speaking prompt (EE/EO)."""

    section = models.CharField(max_length=2, choices=SECTION_CHOICES)
    cefr_level = models.CharField(max_length=2, choices=CEFR_CHOICES)
    title = models.CharField(max_length=300)
    instructions_fr = models.TextField(blank=True, default="")
    instructions_en = models.TextField(blank=True, default="")
    content = models.JSONField(default=dict)
    # CE: {text_fr, text_en, questions: [{prompt, options, correct_answer, explanation}]}
    # CO: {passage_fr, questions: [{prompt, options, correct_answer, explanation}]}
    # EE: {prompt_fr, prompt_en, word_limit, rubric}
    # EO: {prompt_fr, prompt_en, duration_seconds, rubric}
    time_limit_seconds = models.PositiveIntegerField(default=0)
    order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    language = models.CharField(
        max_length=8,
        choices=LANGUAGE_CHOICES,
        default="fr",
        db_index=True,
    )
    # A task of an exam bank, e.g. "tcf-ee-001-t1". Such a row is exam-only:
    # never listed, started or counted in practice. Only checked rows are drawn.
    bank_id = models.CharField(max_length=40, null=True, blank=True, unique=True)
    checked = models.BooleanField(default=False)

    class Meta:
        db_table = "exam_prep_exercises"
        ordering = ["order", "cefr_level"]

    def __str__(self):
        return f"[{self.section}/{self.cefr_level}] {self.title}"


class ExamSession(models.Model):
    """A user's attempt at a set of exam exercises."""

    KIND_CHOICES = [
        ("practice", "Practice"),
        ("exam_short", "Short exam"),
        ("exam_full", "Full exam"),
        ("training", "Training"),
    ]
    EXAM_KINDS = ("exam_short", "exam_full")
    # With help and without a timer: never an exam, so not among EXAM_KINDS.
    TRAINING = "training"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="exam_sessions"
    )
    section = models.CharField(max_length=2, choices=SECTION_CHOICES)
    cefr_level = models.CharField(max_length=2, choices=CEFR_CHOICES, blank=True)
    mode = models.CharField(max_length=10, choices=MODE_CHOICES, default="practice")
    kind = models.CharField(max_length=12, choices=KIND_CHOICES, default="practice", db_index=True)
    # The questions drawn for this session, in order, as
    # [{"exercise_id": int, "question_index": int}]. Practice adds the `mark` of each
    # question's wording (practice.py). Empty for a practice session begun before
    # practice kept them: it cannot be shown again.
    drawn = models.JSONField(default=list)
    # Exam mode: index in `drawn` of the next unanswered question.
    position = models.PositiveIntegerField(default=0)
    deadline_at = models.DateTimeField(null=True, blank=True)
    # The clock: an untimed session has no deadline. A pause moves the deadline on
    # resume by its length; `paused_seconds` adds up the pauses that are over.
    timed = models.BooleanField(default=True)
    paused_at = models.DateTimeField(null=True, blank=True)
    paused_seconds = models.PositiveIntegerField(default=0)
    pause_count = models.PositiveIntegerField(default=0)
    last_activity_at = models.DateTimeField(null=True, blank=True)
    # False when the app closed the session itself, not the learner.
    closed_by_learner = models.BooleanField(default=True)
    started_at = models.DateTimeField(auto_now_add=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    score = models.FloatField(null=True, blank=True)
    max_score = models.FloatField(null=True, blank=True)
    time_limit_seconds = models.PositiveIntegerField(default=0)
    # How much the session counts in the TCF report, set when it closes (levels.py).
    weight = models.FloatField(default=0.5)
    # The language of the exercises, set from the learner's target language at start.
    language = models.CharField(
        max_length=8,
        choices=LANGUAGE_CHOICES,
        default="fr",
        db_index=True,
    )

    class Meta:
        db_table = "exam_prep_sessions"
        ordering = ["-started_at"]

    @property
    def is_exam(self) -> bool:
        return self.kind in self.EXAM_KINDS

    @property
    def is_training(self) -> bool:
        return self.kind == self.TRAINING

    @property
    def is_writing_test(self) -> bool:
        """Writing on the bank's tasks, in exam mode or in training: its texts are
        drafts until it is completed, then each task is marked."""
        return self.section == "EE" and (self.is_exam or self.is_training)

    @property
    def is_paused(self) -> bool:
        return self.paused_at is not None

    @classmethod
    def taken(cls) -> models.Q:
        """Sessions that count as a test taken: practice and mock as always, an
        exam only with at least one answer (one closed empty, abandoned or
        closed by the cleanup, does not). Training never does: it is done with help."""
        answered = models.Exists(ExamResponse.objects.filter(session=models.OuterRef("pk")))
        return ~models.Q(kind=cls.TRAINING) & (
            ~models.Q(kind__in=cls.EXAM_KINDS) | models.Q(answered)
        )

    def __str__(self):
        return f"{self.user.username}, {self.section}/{self.cefr_level} ({self.mode})"


class ExamResponse(models.Model):
    """A single answer within an exam session."""

    GRADING_NOT_REQUIRED = "not_required"
    GRADING_PENDING = "pending"
    GRADING_DONE = "done"
    GRADING_FAILED = "failed"
    GRADING_DRAFT = "draft"
    GRADING_STATUS_CHOICES = [
        (GRADING_NOT_REQUIRED, "Not required (auto-graded)"),
        (GRADING_PENDING, "Pending"),
        (GRADING_DONE, "Done"),
        (GRADING_FAILED, "Failed"),
        (GRADING_DRAFT, "Draft"),
    ]

    session = models.ForeignKey(ExamSession, on_delete=models.CASCADE, related_name="responses")
    exercise = models.ForeignKey(ExamExercise, on_delete=models.CASCADE, related_name="responses")
    question_index = models.PositiveIntegerField(default=0)
    user_answer = models.TextField()
    is_correct = models.BooleanField(null=True, blank=True)
    ai_feedback = models.TextField(blank=True, default="")
    score = models.FloatField(default=0)
    max_score = models.FloatField(default=1)
    answered_at = models.DateTimeField(auto_now_add=True)
    # Async grading bookkeeping (EE / EO sections only). Auto-graded sections
    # (CO / CE) leave grading_status at "not_required".
    grading_status = models.CharField(
        max_length=16,
        choices=GRADING_STATUS_CHOICES,
        default=GRADING_NOT_REQUIRED,
        db_index=True,
    )
    grading_task_id = models.CharField(max_length=64, blank=True, default="")
    grading_completed_at = models.DateTimeField(null=True, blank=True)
    # When a text was last handed to the grader: one pending too long after this was
    # lost on the way, and may be sent again.
    grading_queued_at = models.DateTimeField(null=True, blank=True)
    # The number of the last draft autosave taken: an older one arriving late is ignored.
    draft_seq = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "exam_prep_responses"
        constraints = [
            models.UniqueConstraint(
                fields=["session", "exercise", "question_index"],
                name="unique_exam_response_per_question",
            ),
        ]

    def __str__(self):
        return f"Response #{self.question_index} in session {self.session_id}"


class ExamProgress(models.Model):
    """Aggregated progress per user, section and language."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="exam_progress"
    )
    section = models.CharField(max_length=2, choices=SECTION_CHOICES)
    best_score_pct = models.FloatField(default=0)
    sessions_completed = models.PositiveIntegerField(default=0)
    estimated_cefr_level = models.CharField(max_length=2, blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)
    language = models.CharField(
        max_length=8,
        choices=LANGUAGE_CHOICES,
        default="fr",
        db_index=True,
    )

    class Meta:
        db_table = "exam_prep_progress"
        constraints = [
            models.UniqueConstraint(
                fields=["user", "section", "language"],
                name="unique_exam_progress_per_section_language",
            ),
        ]

    def __str__(self):
        return f"{self.user.username}, {self.section}: {self.estimated_cefr_level or 'N/A'}"
