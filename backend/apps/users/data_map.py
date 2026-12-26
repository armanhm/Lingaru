"""Every place in the database that holds something of a learner.

The export (data_export.py) and the deletion (account_deletion.py) both read this
list, and nothing else decides what they do. tests/test_data_map.py walks every
model of the project and fails when a model, a field or a file is not named here:
a new one needs a decision, it is never given or forgotten by accident.

The table of the same things in words, with caches and queues:
docs/superpowers/specs/2026-12-25-account-data-design.md
"""

import json
from collections.abc import Callable
from dataclasses import dataclass, field

from django.apps import apps
from django.db.models import Manager, QuerySet


@dataclass(frozen=True)
class Table:
    """One table of learner rows. Every field of the model is named exactly once."""

    model: str
    # The path from a row to its learner; every step of it cascades.
    owner: str
    # The JSON file and the list in it; no area: deleted with the account, not given.
    area: str = ""
    name: str = ""
    # Given as stored. A link given this way is the other row's id in the same ZIP.
    fields: tuple[str, ...] = ()
    # Links to shared rows, given in words: field -> {name in the JSON: path to read}.
    in_words: dict[str, dict[str, str]] = field(default_factory=dict)
    # Many links, given as a list of words: field -> path to read.
    lists: dict[str, str] = field(default_factory=dict)
    # Uploaded files: field -> folder in the ZIP.
    files: dict[str, str] = field(default_factory=dict)
    # Not given, and why.
    left_out: dict[str, str] = field(default_factory=dict)
    # A last change to a row before it is written.
    clean: Callable[[dict], dict] | None = None
    # The manager that sees every row, when the default one hides some.
    manager: str = ""

    def rows(self, user_id: int) -> QuerySet:
        """All of the learner's rows, whatever the model's default manager hides."""
        model = apps.get_model(self.model)
        manager: Manager = getattr(model, self.manager) if self.manager else model._base_manager
        return manager.filter(**{self.owner: user_id})


def _calm_marking(row: dict) -> dict:
    """The marking as an object. A failed one says so, without the technical error."""
    text = row.pop("ai_feedback")
    try:
        marking = json.loads(text) if text else None
    except ValueError:
        marking = text
    if isinstance(marking, dict) and "error" in marking:
        marking = {"error": "marking_failed"}
    return {**row, "marking": marking}


_WORD = {"vocabulary": {"french": "vocabulary__french", "english": "vocabulary__english"}}
_LESSON = {"lesson": {"lesson": "lesson__title"}}
_INTERNAL = "used by the app only"

USER = Table(
    "users.User",
    owner="pk",
    left_out={
        "password": "secret",
        "is_superuser": _INTERNAL,
        "is_staff": _INTERNAL,
        "is_active": _INTERNAL,
        "groups": _INTERNAL,
        "user_permissions": _INTERNAL,
    },
)
# The user row is one object, in two files.
PROFILE_FIELDS = (
    "id",
    "username",
    "first_name",
    "last_name",
    "email",
    "telegram_id",
    "date_joined",
    "last_login",
    "city",
    "city_lat",
    "city_lon",
    "native_language",
    "proficiency_level",
)
SETTINGS_FIELDS = (
    "target_language",
    "target_level",
    "ui_language",
    "mode",
    "daily_goal_minutes",
    "timezone",
    "tcf_target_nclc",
    "tcf_exam_date",
    "correct_chat_messages",
    "preferences",
)

TABLES = (
    Table(
        "progress.SRSCard",
        owner="user",
        area="words",
        name="cards",
        fields=(
            "id",
            "word",
            "meaning",
            "example",
            "language",
            "source",
            "saved_at",
            "next_review_at",
            "last_reviewed_at",
            "interval_days",
            "repetitions",
            "last_quality",
            "stability",
            "difficulty",
            "ease_factor",
        ),
        in_words=_WORD,
        left_out={"source_id": _INTERNAL, "word_key": "a copy of the word for searching"},
    ),
    Table(
        "progress.ReviewLog",
        owner="user",
        area="words",
        name="answers",
        fields=(
            "id",
            "card",
            "rating",
            "reviewed_at",
            "day",
            "counted",
            "before",
            "predicted",
            "undone_at",
        ),
        left_out={"ref": _INTERNAL},
        manager="with_undone",
    ),
    Table(
        "core.Attempt",
        owner="user",
        area="practice",
        name="answers",
        fields=(
            "id",
            "source",
            "skill",
            "is_correct",
            "score",
            "prompt",
            "user_answer",
            "expected_answer",
            "helped",
            "level",
            "created_at",
        ),
        in_words={"tested": {"tested": "tested__label_fr"}},
        lists={"points": "points__label_fr"},
        left_out={"source_ref": _INTERNAL},
    ),
    Table(
        "core.LearnerPointState",
        owner="user",
        area="practice",
        name="points",
        fields=(
            "attempts",
            "correct",
            "mistake_weight",
            "strength",
            "last_practised_at",
            "last_mistake_at",
            "due_at",
            "cooldown_until",
            "repetitions",
            "ease",
            "interval_days",
            "stability",
            "difficulty",
            "memory_day",
            "updated_at",
        ),
        in_words={"point": {"point": "point__label_fr", "kind": "point__kind"}},
        left_out={"id": _INTERNAL, "converted_at": _INTERNAL},
    ),
    Table(
        "practice.QuizSession",
        owner="user",
        area="practice",
        name="quizzes",
        fields=("id", "started_at", "completed_at", "score", "total_questions"),
        in_words=_LESSON,
    ),
    Table(
        "practice.QuizAnswer",
        owner="session__user",
        area="practice",
        name="quiz_answers",
        fields=("id", "session", "user_answer", "is_correct", "answered_at"),
        in_words={"question": {"question": "question__prompt"}},
    ),
    Table(
        "grammar.GrammarMastery",
        owner="user",
        area="practice",
        name="grammar_topics",
        fields=(
            "attempts",
            "correct_count",
            "mastery_score",
            "last_drilled_at",
            "next_review_at",
            "interval_days",
            "ease_factor",
            "updated_at",
        ),
        in_words={"topic": {"topic": "topic__title"}},
        left_out={"id": _INTERNAL},
    ),
    Table(
        "grammar.GrammarSession",
        owner="user",
        area="practice",
        name="grammar_sessions",
        fields=(
            "id",
            "mode",
            "started_at",
            "completed_at",
            "score",
            "total",
            "mastery_before",
            "mastery_after",
        ),
        in_words={"topic": {"topic": "topic__title"}},
        left_out={
            "items": "numbers and choices of the questions; the answers name them",
            "helped": "numbers of questions; the attempts say which answers had help",
        },
    ),
    Table(
        "grammar.GrammarAnswer",
        owner="session__user",
        area="practice",
        name="grammar_answers",
        fields=("id", "session", "user_answer", "is_correct", "answered_at"),
        in_words={"drill_item": {"question": "drill_item__prompt"}},
    ),
    Table(
        "progress.LessonCompletion",
        owner="user",
        area="practice",
        name="lessons_done",
        fields=("completed_at", "score", "total_questions"),
        in_words=_LESSON,
        left_out={"id": _INTERNAL},
    ),
    Table(
        "media.PronunciationAttempt",
        owner="user",
        area="practice",
        name="pronunciation",
        fields=(
            "id",
            "expected_text",
            "transcription",
            "accuracy_score",
            "feedback",
            "created_at",
        ),
        in_words=_WORD,
        files={"audio_file": "recordings"},
    ),
    Table(
        "gamification.MiniGameResult",
        owner="user",
        area="practice",
        name="games",
        fields=("game", "language", "score", "total", "moves", "played_at"),
        left_out={"id": _INTERNAL},
    ),
    Table(
        "core.DailySession",
        owner="user",
        area="daily_sessions",
        name="sessions",
        fields=(
            "id",
            "date",
            "status",
            "weather",
            "items",
            "practice",
            "examples",
            "target_reasons",
            "daily_pick",
            "steps",
            "returning_mistakes",
            "answers",
            "feedback",
            "built_at",
            "last_opened_at",
        ),
        in_words={"article": {"article": "article__title"}},
        lists={"targets": "targets__label_fr"},
        left_out={"settled": _INTERNAL},
    ),
    Table(
        "core.PracticeAnswer",
        owner="user",
        area="daily_sessions",
        name="writing_and_speaking",
        fields=(
            "id",
            "session",
            "item_id",
            "kind",
            "given",
            "status",
            "result",
            "created_at",
            "marked_at",
        ),
        left_out={"tries": _INTERNAL},
    ),
    Table(
        "core.ReviewSession",
        owner="user",
        area="daily_sessions",
        name="reviews",
        fields=(
            "id",
            "date",
            "mode",
            "items",
            "answers",
            "feedback",
            "steps",
            "due_found",
            "created_at",
        ),
    ),
    Table(
        "core.FollowUp",
        owner="user",
        area="daily_sessions",
        name="questions_asked",
        fields=(
            "id",
            "daily_session",
            "review_session",
            "item_id",
            "kind",
            "question",
            "hint",
            "status",
            "steps",
            "answer",
            "blocks",
            "practice",
            "practice_answers",
            "created_at",
            "finished_at",
        ),
        left_out={"ai_calls": _INTERNAL},
    ),
    Table(
        "core.LearnerProfile",
        owner="user",
        area="daily_sessions",
        name="difficulty",
        fields=("level_offset", "pending_signal", "interests_set", "last_seen_at"),
        left_out={"id": _INTERNAL},
    ),
    Table(
        "core.TopicInterest",
        owner="user",
        area="daily_sessions",
        name="interests",
        fields=("topic", "weight", "picked"),
        left_out={"id": _INTERNAL},
    ),
    Table(
        "exam_prep.ExamSession",
        owner="user",
        area="exams",
        name="sessions",
        fields=(
            "id",
            "section",
            "cefr_level",
            "mode",
            "kind",
            "language",
            "timed",
            "time_limit_seconds",
            "started_at",
            "deadline_at",
            "paused_at",
            "paused_seconds",
            "pause_count",
            "last_activity_at",
            "completed_at",
            "closed_by_learner",
            "score",
            "max_score",
            "weight",
        ),
        left_out={
            "drawn": "numbers of the questions; the answers name them",
            "position": _INTERNAL,
        },
    ),
    Table(
        "exam_prep.ExamResponse",
        owner="session__user",
        area="exams",
        name="answers",
        fields=(
            "id",
            "session",
            "question_index",
            "user_answer",
            "is_correct",
            "ai_feedback",
            "score",
            "max_score",
            "answered_at",
            "grading_status",
            "grading_completed_at",
        ),
        in_words={"exercise": {"exercise": "exercise__title"}},
        left_out={
            "grading_task_id": _INTERNAL,
            "grading_queued_at": _INTERNAL,
            "draft_seq": _INTERNAL,
        },
        clean=_calm_marking,
    ),
    Table(
        "exam_prep.ExamProgress",
        owner="user",
        area="exams",
        name="progress",
        fields=(
            "section",
            "language",
            "best_score_pct",
            "sessions_completed",
            "estimated_cefr_level",
            "updated_at",
        ),
        left_out={"id": _INTERNAL},
    ),
    Table(
        "assistant.Conversation",
        owner="user",
        area="chats",
        name="conversations",
        fields=(
            "id",
            "title",
            "context",
            "level",
            "created_at",
            "summary",
            "summary_updated_at",
        ),
        left_out={"summary_through": _INTERNAL},
    ),
    Table(
        "assistant.Message",
        owner="conversation__user",
        area="chats",
        name="messages",
        fields=(
            "id",
            "conversation",
            "role",
            "content",
            "blocks",
            "corrections",
            "correction_status",
            "provider",
            "created_at",
        ),
        left_out={"tokens_used": _INTERNAL},
    ),
    Table(
        "assistant.ImageQuery",
        owner="user",
        area="chats",
        name="pictures",
        fields=("id", "conversation", "question", "ai_response", "created_at"),
        files={"image_file": "pictures"},
    ),
    Table(
        "agents.AgentRun",
        owner="user",
        area="chats",
        name="agents",
        fields=("conversation", "started_at"),
        in_words={"agent": {"agent": "agent__name"}},
        left_out={"id": _INTERNAL},
    ),
    Table(
        "agents.CoachSession",
        owner="conversation__user",
        area="chats",
        name="grammar_coach",
        fields=("id", "conversation", "created_at"),
        in_words={"topic": {"topic": "topic__title"}},
        left_out={"topic_at": _INTERNAL, "explaining_since": _INTERNAL},
    ),
    Table(
        "agents.CoachRound",
        owner="coach__conversation__user",
        area="chats",
        name="grammar_coach_rounds",
        fields=("coach", "session", "reasons"),
        left_out={"id": _INTERNAL, "asked": _INTERNAL},
    ),
    Table(
        "my_notes.MyNote",
        owner="user",
        area="notes",
        name="notes",
        fields=(
            "id",
            "title",
            "kind",
            "body_markdown",
            "tags",
            "language",
            "is_favorite",
            "is_public",
            "created_at",
            "updated_at",
        ),
    ),
    Table(
        "memory.MemoryNote",
        owner="user",
        area="memory",
        name="notes",
        fields=(
            "id",
            "content",
            "category",
            "source",
            "is_active",
            "language",
            "created_at",
            "updated_at",
        ),
    ),
    Table(
        "memory.MemoryExtractionLog",
        owner="user",
        area="memory",
        name="looked_for_notes",
        fields=("message", "note", "extracted", "created_at"),
        left_out={"id": _INTERNAL, "raw_output": "the model's raw reply or an error text"},
    ),
    Table(
        "progress.MistakeEntry",
        owner="user",
        area="mistakes",
        name="mistakes",
        fields=(
            "id",
            "prompt",
            "user_answer",
            "correct_answer",
            "mistake_type",
            "source",
            "language",
            "created_at",
            "reviewed",
        ),
        in_words={"question": {"question": "question__prompt"}, **_WORD},
    ),
    Table(
        "gamification.UserStats",
        owner="user",
        area="progress",
        name="totals",
        fields=(
            "total_xp",
            "level",
            "current_streak",
            "longest_streak",
            "last_active_date",
        ),
        left_out={"id": _INTERNAL},
    ),
    Table(
        "gamification.XPTransaction",
        owner="user",
        area="progress",
        name="xp",
        fields=("activity_type", "xp_amount", "created_at"),
        left_out={"id": _INTERNAL, "source_id": _INTERNAL},
    ),
    Table(
        "gamification.UserBadge",
        owner="user",
        area="progress",
        name="badges",
        fields=("earned_at", "announced_at"),
        in_words={"badge": {"badge": "badge__name", "description": "badge__description"}},
        left_out={"id": _INTERNAL},
    ),
    Table(
        "documents.Document",
        owner="user",
        area="documents",
        name="documents",
        fields=("id", "title", "file_type", "page_count", "uploaded_at", "processed"),
        files={"file": "documents"},
        left_out={"processing_error": "a technical error text"},
    ),
    Table(
        "discover.UserDiscoverHistory",
        owner="user",
        area="discover",
        name="cards_seen",
        fields=("seen_at", "interacted"),
        in_words={"card": {"card": "card__title", "type": "card__type"}},
        left_out={"id": _INTERNAL},
    ),
    Table(
        "discover.UserTriviaSeen",
        owner="user",
        area="discover",
        name="trivia_seen",
        fields=("seen_at",),
        in_words={"template": {"trivia": "template__title"}},
        left_out={"id": _INTERNAL},
    ),
    # Deleted with the account, not given.
    Table(
        "documents.DocumentChunk",
        owner="document__user",
        left_out=dict.fromkeys(
            (
                "id",
                "document",
                "content",
                "chunk_index",
                "page_number",
                "embedding",
                "embedding_model",
            ),
            "a machine copy of the document, which is given",
        ),
    ),
    Table(
        "admin.LogEntry",
        owner="user",
        left_out=dict.fromkeys(
            (
                "id",
                "action_time",
                "content_type",
                "object_id",
                "object_repr",
                "action_flag",
                "change_message",
            ),
            "the staff's log of changes",
        ),
    ),
)

# Models with nothing of a learner in them, and why each one is here.
SHARED = {
    "agents.Agent": "the agents of the app",
    "aipool.AICall": "counts per AI model; no learner, no text",
    "auth.Group": "staff roles",
    "auth.Permission": "staff roles",
    "content.GrammarRule": "course material",
    "content.Lesson": "course material",
    "content.Question": "course material",
    "content.ReadingText": "course material",
    "content.Topic": "course material",
    "content.VideoExpression": "course material",
    "content.VideoLesson": "course material",
    "content.VideoVocabulary": "course material",
    "content.Vocabulary": "course material",
    "contenttypes.ContentType": "the names of the tables",
    "core.MapPoint": "course material",
    "core.Trap": "course material",
    "dictionary.DictionaryCache": "dictionary entries, for everyone",
    "discover.DiscoverCard": "news and cards, for everyone",
    "discover.TriviaTemplate": "course material",
    "exam_prep.ExamExercise": "course material",
    "gamification.Badge": "the badges there are",
    "grammar.GrammarCategory": "course material",
    "grammar.GrammarDrillItem": "course material",
    "grammar.GrammarTopic": "course material",
    "grammar.TopicVideo": "course material",
    "media.AudioClip": "spoken text for everyone; no link to who asked, pruned when unused",
    "notes.Note": "course material",
    "notes.NoteWord": "course material",
    "sessions.Session": "no link to the user; account_deletion.py reads and ends them",
    "users.LeftoverFile": "file names on their way out, emptied by itself",
}

# File fields of shared models: never given, never deleted with an account.
SHARED_FILES = frozenset(
    {"grammar.TopicVideo.video", "grammar.TopicVideo.cover", "media.AudioClip.audio_file"}
)

# The JSON files, in the order of the README.
AREAS = tuple(dict.fromkeys(table.area for table in TABLES if table.area))
FILE_TABLES = tuple(table for table in TABLES if table.files)
