"""Gamification constants: what earns XP, level thresholds, badge definitions."""

from django.db import models


class XPActivity(models.TextChoices):
    """What earns XP: the stored activity type, the XP for one, and its name in the history.

    The last three are families. They are stored with their kind (`of`): `mini_game_<game>`,
    `grammar_<mode>`, `exam_<section>_<mode>`. What a perfect grammar session adds and what a
    mock exam earns are rules of those apps.

    A new activity needs its name in the locales too (`gamification.activities`).
    """

    QUIZ_CORRECT = "quiz_correct", 5, "Quiz, correct answer"
    QUIZ_PERFECT = "quiz_perfect", 25, "Quiz, perfect score"
    LESSON_COMPLETE = "lesson_complete", 50, "Lesson completed"
    SRS_REVIEW = "srs_review", 10, "SRS card reviewed"
    CONJUGATION_DRILL = "conjugation_drill", 10, "Conjugation drill"
    DICTATION = "dictation", 15, "Dictation exercise"
    PRONUNCIATION = "pronunciation", 5, "Pronunciation exercise"
    AI_CONVERSATION = "ai_conversation", 15, "AI conversation"
    DISCOVER_INTERACT = "discover_interact", 3, "Discover card"
    MINI_GAME = "mini_game", 2, "Mini game"
    GRAMMAR = "grammar", 3, "Grammar"
    EXAM = "exam", 15, "Exam"

    def __new__(cls, value, xp):
        activity = str.__new__(cls, value)
        activity._value_ = value
        activity.xp = xp
        return activity

    def of(self, kind: str) -> str:
        """The stored type of one kind of a family."""
        return f"{self.value}_{kind}"


def activity_label(activity_type: str) -> str:
    """The English name of a stored activity type; the page has its own translations."""
    for activity in XPActivity:
        if activity_type == activity.value:
            return activity.label
        if activity_type.startswith(activity.of("")):
            kind = activity_type.removeprefix(activity.of("")).replace("_", " ")
            return f"{activity.label}, {kind}"
    return activity_type.replace("_", " ").title()


# Level thresholds, (min_xp, level_name)
LEVEL_THRESHOLDS = [
    (0, "Debutant"),
    (100, "Explorateur"),
    (500, "Apprenti"),
    (1500, "Intermediaire"),
    (5000, "Avance"),
    (10000, "Expert"),
]

# Default badge definitions for seeding
DEFAULT_BADGES = [
    {
        "name": "First Quiz",
        "description": "Complete your first quiz",
        "icon": "trophy",
        "criteria_type": "quizzes_completed",
        "criteria_value": 1,
    },
    {
        "name": "Quiz Master",
        "description": "Complete 50 quizzes",
        "icon": "star",
        "criteria_type": "quizzes_completed",
        "criteria_value": 50,
    },
    {
        "name": "Perfect Score",
        "description": "Get a perfect score on a quiz",
        "icon": "bullseye",
        "criteria_type": "perfect_quizzes",
        "criteria_value": 1,
    },
    {
        "name": "Week Warrior",
        "description": "Maintain a 7-day streak",
        "icon": "fire",
        "criteria_type": "streak_days",
        "criteria_value": 7,
    },
    {
        "name": "Month Master",
        "description": "Maintain a 30-day streak",
        "icon": "flame",
        "criteria_type": "streak_days",
        "criteria_value": 30,
    },
    {
        "name": "XP Collector",
        "description": "Earn 1000 XP",
        "icon": "gem",
        "criteria_type": "total_xp",
        "criteria_value": 1000,
    },
    {
        "name": "XP Legend",
        "description": "Earn 10000 XP",
        "icon": "crown",
        "criteria_type": "total_xp",
        "criteria_value": 10000,
    },
    {
        "name": "Conversationalist",
        "description": "Have 10 AI conversations",
        "icon": "chat",
        "criteria_type": "ai_conversations",
        "criteria_value": 10,
    },
    {
        "name": "Apprenti",
        "description": "Reach level Apprenti",
        "icon": "medal",
        "criteria_type": "level",
        "criteria_value": 500,
    },
    {
        "name": "Expert",
        "description": "Reach level Expert",
        "icon": "diamond",
        "criteria_type": "level",
        "criteria_value": 10000,
    },
]
