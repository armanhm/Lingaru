from django.db import models


class AICall(models.Model):
    """One AI request the pool sent. Never holds prompt or reply text."""

    class Outcome(models.TextChoices):
        ANSWERED = "answered"
        QUOTA = "quota"
        TIMEOUT = "timeout"
        ERROR = "error"
        BAD_OUTPUT = "bad_output"

    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    job = models.CharField(max_length=16)
    priority = models.CharField(max_length=16)
    model_id = models.CharField(max_length=64)
    input_tokens = models.PositiveIntegerField(default=0)
    output_tokens = models.PositiveIntegerField(default=0)
    outcome = models.CharField(max_length=16, choices=Outcome.choices)
    duration_ms = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "aipool_calls"
