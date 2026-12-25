"""Shared language constants used across multiple apps.

Lives in its own module (not apps.users.models) so other apps can
import LANGUAGE_CHOICES without triggering a User-model import cycle
when their migrations run.
"""

LANGUAGE_CHOICES = [
    ("fr", "French"),
    ("en", "English"),
]
LANGUAGE_CODES = {code for code, _ in LANGUAGE_CHOICES}

# New flashcards a day (preferences["srs_new_per_day"]).
SRS_NEW_PER_DAY_CHOICES = (0, 5, 10, 20)
SRS_NEW_PER_DAY_DEFAULT = 5
# How sure a learner wants to be of a flashcard when it comes back, as a percentage
# (preferences["srs_target"]).
SRS_TARGET_CHOICES = (85, 90, 95)
SRS_TARGET_DEFAULT = 90
