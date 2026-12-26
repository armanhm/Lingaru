"""A learner with something in every table of data_map.py, and three files."""

from django.contrib.admin.models import CHANGE, LogEntry
from django.contrib.contenttypes.models import ContentType
from django.core.files.base import ContentFile
from django.utils import timezone

from apps.agents.models import Agent, AgentRun, CoachRound, CoachSession
from apps.assistant.models import Conversation, ImageQuery, Message
from apps.content.models import Lesson, Question, Topic, Vocabulary
from apps.core.models import (
    Attempt,
    DailySession,
    FollowUp,
    LearnerPointState,
    LearnerProfile,
    MapPoint,
    PracticeAnswer,
    ReviewSession,
    TopicInterest,
)
from apps.discover.models import DiscoverCard, TriviaTemplate, UserDiscoverHistory, UserTriviaSeen
from apps.documents.models import Document, DocumentChunk
from apps.exam_prep.models import ExamExercise, ExamProgress, ExamResponse, ExamSession
from apps.gamification.models import Badge, MiniGameResult, UserBadge, UserStats, XPTransaction
from apps.grammar.models import (
    GrammarAnswer,
    GrammarCategory,
    GrammarDrillItem,
    GrammarMastery,
    GrammarSession,
    GrammarTopic,
)
from apps.media.models import AudioClip, PronunciationAttempt
from apps.memory.models import MemoryExtractionLog, MemoryNote
from apps.my_notes.models import MyNote
from apps.practice.models import QuizAnswer, QuizSession
from apps.progress.models import LessonCompletion, MistakeEntry, ReviewLog, SRSCard
from tests.factories import UserFactory


class Course:
    """The shared rows every learner's data points at."""

    def __init__(self):
        self.topic = Topic.objects.create(
            name_fr="La maison", name_en="Home", order=1, difficulty_level=1
        )
        self.lesson = Lesson.objects.create(
            topic=self.topic, type="vocab", title="Les pièces", order=1, difficulty=1
        )
        self.word = Vocabulary.objects.create(
            lesson=self.lesson, french="la cuisine", english="the kitchen"
        )
        self.question = Question.objects.create(
            lesson=self.lesson, type="mcq", prompt="the kitchen?", correct_answer="x", difficulty=1
        )
        self.point = MapPoint.objects.create(kind="word", key="word:cuisine", label_fr="la cuisine")
        category = GrammarCategory.objects.create(name="Verbes", slug="verbes", order=1)
        self.grammar = GrammarTopic.objects.create(
            category=category, title="Le passé composé", slug="passe-compose", cefr_level="A2"
        )
        self.drill = GrammarDrillItem.objects.create(
            topic=self.grammar, type="mcq", prompt="J'__ mangé", correct_answer="ai"
        )
        self.exercise = ExamExercise.objects.create(
            section="EE", cefr_level="B1", title="Un message", content={"prompt_fr": "Écris."}
        )
        self.badge = Badge.objects.create(
            name="First step", description="d", icon="i", criteria_type="xp", criteria_value=1
        )
        self.card = DiscoverCard.objects.create(type="news", title="Une nouvelle")
        self.trivia = TriviaTemplate.objects.create(slug="t", title="Un fait", fact_fr="f")
        self.agent = Agent.objects.create(slug="coach", name="Coach", system_prompt="p")
        self.clip = AudioClip(text_content="la cuisine", language="fr")
        self.clip.audio_file.save("shared.mp3", ContentFile(b"shared sound"))


def _file(text: str, name: str) -> ContentFile:
    return ContentFile(text.encode(), name=name)


def full_learner(course: Course, name: str, staff=None, **fields):
    """Every text of this learner holds `name`, so a mix-up of two learners shows."""
    now = timezone.now()
    user = UserFactory(username=name, email=f"{name}@example.com", first_name=name, **fields)

    card = SRSCard.objects.create(user=user, vocabulary=course.word)
    own = SRSCard.objects.create(
        user=user, word=f"mot de {name}", meaning=f"word of {name}", language="fr"
    )
    log = {"user": user, "rating": "good", "reviewed_at": now, "day": now.date(), "before": {}}
    ReviewLog.objects.create(card=card, counted=True, ref="a", **log)
    ReviewLog.objects.create(card=own, counted=True, ref="b", undone_at=now, **log)

    attempt = Attempt.objects.create(
        user=user,
        source="dictation",
        source_ref=f"dictation:{name}",
        skill="listening",
        user_answer=f"answer of {name}",
        tested=course.point,
    )
    attempt.points.add(course.point)
    LearnerPointState.objects.create(user=user, point=course.point)
    LearnerProfile.objects.create(user=user)
    TopicInterest.objects.create(user=user, topic="culture", weight=1)
    day = DailySession.objects.create(
        user=user, date=now.date(), status="full", article=course.card, answers={"q1": name}
    )
    day.targets.add(course.point)
    review = ReviewSession.objects.create(user=user, date=now.date(), mode="due")
    PracticeAnswer.objects.create(
        user=user, session=day, item_id="w1", kind="write", given=f"text of {name}"
    )
    FollowUp.objects.create(user=user, daily_session=day, kind="ask", question=f"why, {name}?")
    FollowUp.objects.create(user=user, review_session=review, kind="ask", question=f"and {name}?")

    quiz = QuizSession.objects.create(user=user, lesson=course.lesson, total_questions=1)
    QuizAnswer.objects.create(
        session=quiz, question=course.question, user_answer=f"quiz {name}", is_correct=True
    )
    LessonCompletion.objects.create(user=user, lesson=course.lesson)
    MistakeEntry.objects.create(
        user=user, question=course.question, user_answer=f"wrong {name}", correct_answer="x"
    )
    GrammarMastery.objects.create(user=user, topic=course.grammar)
    grammar = GrammarSession.objects.create(user=user, topic=course.grammar)
    GrammarAnswer.objects.create(
        session=grammar, drill_item=course.drill, user_answer=f"drill {name}", is_correct=False
    )

    exam = ExamSession.objects.create(user=user, section="EE", kind="exam_short")
    ExamResponse.objects.create(
        session=exam,
        exercise=course.exercise,
        user_answer=f"exam text of {name}",
        ai_feedback='{"score": 12, "comment": "Bien, %s"}' % name,
        grading_status="done",
        grading_task_id=f"task-id-of-{name}",
    )
    ExamProgress.objects.create(user=user, section="EE")

    chat = Conversation.objects.create(user=user, title=f"chat of {name}")
    message = Message.objects.create(conversation=chat, role="user", content=f"hello from {name}")
    Message.objects.create(conversation=chat, role="assistant", content=f"hello {name}")
    AgentRun.objects.create(user=user, agent=course.agent, conversation=chat)
    coach = CoachSession.objects.create(conversation=chat, topic=course.grammar)
    CoachRound.objects.create(
        coach=coach, session=grammar, reasons={str(course.drill.pk): f"reason for {name}"}
    )
    ImageQuery.objects.create(
        user=user, conversation=chat, image_file=_file(f"picture of {name}", f"{name}.png")
    )
    note = MemoryNote.objects.create(user=user, content=f"{name} likes trains")
    MemoryExtractionLog.objects.create(
        user=user, message=message, note=note, extracted=True, raw_output=f"raw reply about {name}"
    )
    MyNote.objects.create(user=user, title=f"note of {name}", is_public=True, tags=["été"])

    UserStats.objects.update_or_create(user=user, defaults={"total_xp": 5})
    XPTransaction.objects.create(user=user, activity_type="quiz", xp_amount=5, source_id="s1")
    UserBadge.objects.create(user=user, badge=course.badge)
    MiniGameResult.objects.create(user=user, game="gender_snap", score=1, total=2)
    UserDiscoverHistory.objects.create(user=user, card=course.card)
    UserTriviaSeen.objects.create(user=user, template=course.trivia)

    document = Document.objects.create(
        user=user,
        title=f"document of {name}",
        file=_file(f"pages of {name}", f"cahier {name} été.txt"),
        file_type="txt",
    )
    DocumentChunk.objects.create(document=document, content=f"pages of {name}", chunk_index=0)
    PronunciationAttempt.objects.create(
        user=user,
        vocabulary=course.word,
        expected_text="la cuisine",
        audio_file=_file(f"voice of {name}", f"{name}.webm"),
    )
    # An older attempt, whose recording the nightly prune took away.
    PronunciationAttempt.objects.create(user=user, expected_text="le chat", audio_file="")

    # What the account did in the admin when it was staff, and what the staff did to it.
    kind = ContentType.objects.get_for_model
    LogEntry.objects.create(
        user=user,
        content_type=kind(Topic),
        object_id=str(course.topic.pk),
        object_repr="La maison",
        action_flag=CHANGE,
    )
    if staff is not None:
        for row in (user, document):
            LogEntry.objects.create(
                user=staff,
                content_type=kind(type(row)),
                object_id=str(row.pk),
                object_repr=str(row),
                action_flag=CHANGE,
                change_message=f"changed {name}",
            )
    return user
