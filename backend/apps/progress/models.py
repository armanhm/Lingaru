from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.users.constants import LANGUAGE_CHOICES

from .words import fold_word


class SRSCard(models.Model):
    """A spaced-repetition card for one learner.

    A card either points at a shared vocabulary row or carries the learner's
    own word (saved from a tapped word), never both. `stability` and `difficulty` are what
    the memory model (scheduling.py) knows of the word, null until its first answer.
    `ease_factor` was SM-2's and no longer moves; it stays for one release.

    A card is new until its first review (`last_reviewed_at` is null). Then it is due from
    the session day of `next_review_at`; a new card's `next_review_at` means nothing. What
    a learner is shown each day is decided in daily.py.
    """

    SOURCE_CHOICES = [("news", "News"), ("lesson", "Lesson")]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="srs_cards",
    )
    vocabulary = models.ForeignKey(
        "content.Vocabulary",
        on_delete=models.CASCADE,
        related_name="srs_cards",
        null=True,
        blank=True,
    )
    # A personal card's own word, in the language learned, and its meaning.
    word = models.CharField(max_length=300, blank=True, default="")
    meaning = models.CharField(max_length=300, blank=True, default="")
    example = models.CharField(max_length=300, blank=True, default="")
    language = models.CharField(max_length=8, choices=LANGUAGE_CHOICES, blank=True, default="")
    source = models.CharField(max_length=10, choices=SOURCE_CHOICES, blank=True, default="")
    source_id = models.PositiveIntegerField(null=True, blank=True)
    # fold_word(word), so the same word in another form is one card.
    word_key = models.CharField(max_length=300, blank=True, default="", editable=False)
    stability = models.FloatField(null=True, blank=True)
    difficulty = models.FloatField(null=True, blank=True)
    ease_factor = models.FloatField(default=2.5)
    interval_days = models.PositiveIntegerField(default=0)
    next_review_at = models.DateTimeField(default=timezone.now)
    repetitions = models.PositiveIntegerField(default=0)
    last_quality = models.PositiveIntegerField(default=0)
    last_reviewed_at = models.DateTimeField(null=True, blank=True)
    # When the learner saved the word themselves or took it from a note; null on a seeded card.
    saved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "progress_srs_cards"
        constraints = [
            models.UniqueConstraint(
                fields=["user", "vocabulary"],
                name="unique_srs_card_per_user_vocab",
            ),
            models.CheckConstraint(
                condition=(Q(vocabulary__isnull=False) & Q(word=""))
                | (Q(vocabulary__isnull=True) & ~Q(word="") & ~Q(language="") & ~Q(word_key="")),
                name="srs_card_vocabulary_or_own_word",
            ),
            models.UniqueConstraint(
                fields=["user", "language", "word_key"],
                condition=Q(vocabulary__isnull=True),
                name="unique_personal_srs_word",
            ),
        ]
        ordering = ["next_review_at"]
        indexes = [
            # The cards of a day (daily.py): one learner's cards by due time.
            models.Index(fields=["user", "next_review_at"], name="srs_user_due_idx"),
        ]

    def __str__(self):
        return f"SRS: {self.user.username}, {self.french_text}"

    def save(self, *args, **kwargs):
        if self.vocabulary_id is None:
            self.word_key = fold_word(self.word)
        super().save(*args, **kwargs)

    @property
    def french_text(self) -> str:
        if self.vocabulary_id is not None:
            return self.vocabulary.french
        return self.word if self.language == "fr" else self.meaning

    @property
    def english_text(self) -> str:
        if self.vocabulary_id is not None:
            return self.vocabulary.english
        return self.word if self.language == "en" else self.meaning

    @property
    def pronunciation_text(self) -> str:
        if self.vocabulary_id is not None:
            return self.vocabulary.pronunciation
        return ""

    @property
    def example_text(self) -> str:
        if self.vocabulary_id is not None:
            return self.vocabulary.example_sentence
        return self.example


class AnswerManager(models.Manager):
    """The answers that stand: those the learner took back are left out."""

    def get_queryset(self):
        return super().get_queryset().filter(undone_at__isnull=True)


class ReviewLog(models.Model):
    """One answer to a flashcard, kept to undo it and to tune the schedule later.

    Only the first answer of a card on a session day moves its schedule (`counted`), and
    only when no later one has moved it; the others are practice. An answer taken back
    keeps its row, so that it is known when it is sent again, but `objects` and
    `card.reviews` never show it. Only `with_undone` does.
    """

    RATING_CHOICES = [("again", "Again"), ("hard", "Hard"), ("good", "Good")]

    card = models.ForeignKey(SRSCard, on_delete=models.CASCADE, related_name="reviews")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="srs_reviews",
    )
    rating = models.CharField(max_length=5, choices=RATING_CHOICES)
    # When the learner answered, which can be days before the answer arrived.
    reviewed_at = models.DateTimeField()
    # The learner's session day (03:00 to 02:59 in their time zone).
    day = models.DateField()
    counted = models.BooleanField()
    # The card's schedule before this answer, for undo and tuning.
    before = models.JSONField()
    # The chance of remembering the model gave the word before this counted answer; null for
    # a new word, for practice and for answers from before the model.
    predicted = models.FloatField(null=True, blank=True)
    # The name of this answer, from the page or made here: one sent again is not a second
    # answer, and an undo says which one it takes back.
    ref = models.CharField(max_length=64)
    undone_at = models.DateTimeField(null=True, blank=True)

    # The first manager is the default one, which card.reviews uses too.
    objects = AnswerManager()
    with_undone = models.Manager()

    class Meta:
        db_table = "progress_review_log"
        constraints = [
            models.UniqueConstraint(
                fields=["card", "day"],
                condition=Q(counted=True, undone_at__isnull=True),
                name="one_counted_review_per_card_day",
            ),
            models.UniqueConstraint(fields=["card", "ref"], name="one_review_per_card_ref"),
        ]
        indexes = [models.Index(fields=["user", "day"], name="review_log_user_day_idx")]

    def __str__(self):
        return f"Review: card {self.card_id}, {self.day}, {self.rating}"


class MistakeEntry(models.Model):
    """Records a single mistake made by a user during practice."""

    MISTAKE_TYPE_CHOICES = [
        ("gender", "Gender"),
        ("conjugation", "Conjugation"),
        ("preposition", "Preposition"),
        ("spelling", "Spelling"),
        ("meaning", "Meaning"),
        ("other", "Other"),
    ]
    # Where the mistake was made; blank for entries from before the field.
    SOURCE_CHOICES = [
        ("lesson_quiz", "Lesson quiz"),
        ("conjugation", "Conjugation"),
        ("chat", "Chat correction"),
        ("word_scramble", "Word scramble"),
        ("match_pairs", "Match pairs"),
        ("gender_snap", "Gender snap"),
        ("speed_round", "Speed round"),
        ("missing_letter", "Missing letter"),
        ("listening_challenge", "Listening challenge"),
        ("exam_reading", "Exam reading"),
        ("exam_listening", "Exam listening"),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="mistakes",
    )
    question = models.ForeignKey(
        "content.Question",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="mistakes",
    )
    # The word a game asked about, when the game had its row.
    vocabulary = models.ForeignKey(
        "content.Vocabulary",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="mistakes",
    )
    # What was asked when there is no question row (a game's word or meaning); blank otherwise.
    prompt = models.TextField(blank=True, default="")
    user_answer = models.TextField()
    correct_answer = models.TextField()
    mistake_type = models.CharField(
        max_length=15,
        choices=MISTAKE_TYPE_CHOICES,
        default="other",
    )
    source = models.CharField(max_length=20, choices=SOURCE_CHOICES, blank=True, default="")
    # The language the mistake was made in: the question's, else the learner's target
    # language at the time (a chat correction has no question).
    language = models.CharField(max_length=8, choices=LANGUAGE_CHOICES, default="fr")
    created_at = models.DateTimeField(auto_now_add=True)
    reviewed = models.BooleanField(default=False)

    class Meta:
        db_table = "progress_mistakes"
        ordering = ["-created_at"]
        indexes = [
            # The journal list, the weekly insights and the chat memory: one learner's
            # newest first in the target language.
            models.Index(
                fields=["user", "language", "-created_at"], name="mistake_user_lang_created_idx"
            ),
        ]

    def __str__(self):
        return f"Mistake: {self.user_answer} (correct: {self.correct_answer})"


class LessonCompletion(models.Model):
    """Records when a user completes a lesson (quiz passed)."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="lesson_completions",
    )
    lesson = models.ForeignKey(
        "content.Lesson",
        on_delete=models.CASCADE,
        related_name="completions",
    )
    completed_at = models.DateTimeField(auto_now_add=True)
    score = models.PositiveIntegerField(default=0)
    total_questions = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "progress_lesson_completions"
        constraints = [
            models.UniqueConstraint(
                fields=["user", "lesson"],
                name="unique_lesson_completion_per_user",
            ),
        ]
        ordering = ["-completed_at"]

    def __str__(self):
        return f"{self.user.username} completed {self.lesson.title}"
