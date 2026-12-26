from django.conf import settings
from django.db import models
from django.utils import timezone


class Agent(models.Model):
    """A specialised assistant tool, admin-editable system prompt and surface metadata.

    Each agent backs a card in the /agents gallery and a dedicated /agents/<slug>
    run page. The chat composer's @-mention popover also routes through this
    table so the slug list is the single source of truth.
    """

    MODE_CHOICES = [
        ("conversation", "Conversation"),
        ("grammar_correction", "Grammar Correction"),
        ("grammar_explanation", "Grammar Explanation"),
    ]

    OUTPUT_SHAPE_CHOICES = [
        ("free_text", "Free text"),
        ("structured", "Structured"),
    ]

    slug = models.SlugField(max_length=64, unique=True)
    name = models.CharField(max_length=80)
    name_en = models.CharField(max_length=80, blank=True, default="")
    emoji = models.CharField(max_length=8, default="✨")
    tint = models.CharField(
        max_length=120,
        default="from-primary-500 to-purple-600",
        help_text="Tailwind gradient pair for the avatar / top band.",
    )
    tagline = models.CharField(max_length=160, blank=True, default="")
    tagline_en = models.CharField(max_length=160, blank=True, default="")
    description = models.TextField(blank=True, default="")
    description_en = models.TextField(blank=True, default="")
    best_for = models.JSONField(default=list, blank=True)
    best_for_en = models.JSONField(default=list, blank=True)
    capabilities = models.JSONField(default=list, blank=True)
    capabilities_en = models.JSONField(default=list, blank=True)
    suggested_questions = models.JSONField(default=list, blank=True)
    suggested_questions_en = models.JSONField(default=list, blank=True)

    system_prompt = models.TextField(
        help_text="System prompt sent to the LLM for every turn of this agent.",
    )
    system_prompt_en = models.TextField(
        blank=True,
        default="",
        help_text="System prompt for EN learners. Falls back to system_prompt if empty.",
    )
    mode = models.CharField(max_length=24, choices=MODE_CHOICES, default="conversation")
    output_shape = models.CharField(
        max_length=12, choices=OUTPUT_SHAPE_CHOICES, default="free_text"
    )

    order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "agents_agent"
        ordering = ["order", "name"]

    def __str__(self):
        return self.name


class AgentRun(models.Model):
    """Pins an assistant Conversation to a specific agent.

    A user can have many AgentRuns per agent, each is a fresh conversation
    thread, listed under the agent's "Recent runs" panel.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="agent_runs",
    )
    agent = models.ForeignKey(
        Agent,
        on_delete=models.CASCADE,
        related_name="runs",
    )
    conversation = models.ForeignKey(
        "assistant.Conversation",
        on_delete=models.CASCADE,
        related_name="agent_runs",
    )
    started_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "agents_run"
        ordering = ["-started_at"]
        indexes = [
            models.Index(fields=["user", "agent", "-started_at"]),
        ]

    def __str__(self):
        return f"{self.user_id} · {self.agent.slug}"


class CoachSession(models.Model):
    """A grammar session the coach leads, in a conversation of its own. Which part it is in
    follows from its topic and its rounds (coach/sessions.py)."""

    conversation = models.OneToOneField(
        "assistant.Conversation", on_delete=models.CASCADE, related_name="coach"
    )
    # Null during the check, which looks for the first point.
    topic = models.ForeignKey(
        "grammar.GrammarTopic",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="coach_sessions",
    )
    # When the session came to its topic: rounds from before belong to an earlier one.
    topic_at = models.DateTimeField(default=timezone.now)
    # Since when the explanation of the topic is being written. Null: it is there.
    explaining_since = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "agents_coach_sessions"
        ordering = ["-created_at", "-id"]

    def __str__(self):
        return f"Coach session {self.pk}"


class CoachRound(models.Model):
    """The questions of one round: an ordinary grammar session, and what the coach said."""

    coach = models.ForeignKey(CoachSession, on_delete=models.CASCADE, related_name="rounds")
    session = models.OneToOneField(
        "grammar.GrammarSession", on_delete=models.CASCADE, related_name="coach_round"
    )
    # {question id: the coach's reason after a wrong answer, null when it had none}
    reasons = models.JSONField(default=dict, blank=True)
    # {question id: since when its reason is being written}
    asked = models.JSONField(default=dict, blank=True)

    class Meta:
        db_table = "agents_coach_rounds"
        ordering = ["id"]

    def __str__(self):
        return f"Round {self.pk} of coach session {self.coach_id}"
