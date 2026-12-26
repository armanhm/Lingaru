from django.db import transaction
from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.content.models import Lesson, Question
from apps.core.attempts import safe_record_attempt
from apps.core.grading import check_quiz_answer
from apps.core.sampling import random_row
from apps.core.skills import quiz_skill
from apps.core.tagging import points_for_question
from apps.gamification.constants import XPActivity
from apps.gamification.services import Award, check_badges, record_activity, safe_check_streak
from apps.notes.constants import course_only, french_note_id

from .models import QuizAnswer, QuizSession
from .serializers import (
    AnswerResultSerializer,
    AnswerSubmitSerializer,
    QuizCompleteSerializer,
    QuizHistorySerializer,
    QuizQuestionSerializer,
    QuizStartSerializer,
)


class QuizStartView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = QuizStartSerializer(
            data=request.data, context={"language": request.user.target_language}
        )
        serializer.is_valid(raise_exception=True)

        lesson_id = serializer.validated_data["lesson_id"]
        # One read serves the empty check, the total and the payload.
        questions = list(Question.objects.filter(lesson_id=lesson_id).select_related("lesson"))

        if not questions:
            return Response(
                {"detail": "This lesson has no questions available."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        session = QuizSession.objects.create(
            user=request.user,
            lesson_id=lesson_id,
            total_questions=len(questions),
        )

        return Response(
            {
                "session_id": session.id,
                "note_id": french_note_id(questions[0].lesson),
                "questions": QuizQuestionSerializer(questions, many=True).data,
            },
            status=status.HTTP_201_CREATED,
        )


class QuizAnswerView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, session_id):
        try:
            session = QuizSession.objects.get(
                pk=session_id,
                user=request.user,
            )
        except QuizSession.DoesNotExist:
            return Response(
                {"detail": "Quiz session not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        if session.completed_at is not None:
            return Response(
                {"detail": "This quiz is already completed."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = AnswerSubmitSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        question_id = serializer.validated_data["question_id"]
        user_answer = serializer.validated_data["answer"]

        # Only a question of this session's lesson can be answered in it.
        try:
            question = Question.objects.get(pk=question_id, lesson_id=session.lesson_id)
        except Question.DoesNotExist:
            return Response(
                {"detail": "Question not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        if QuizAnswer.objects.filter(session=session, question=question).exists():
            return Response(
                {"detail": "This question was already answered."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        is_correct = check_quiz_answer(
            user_answer,
            question.correct_answer,
            question.wrong_answers,
            picked=question.type == "mcq",
        )

        answer = QuizAnswer.objects.create(
            session=session,
            question=question,
            user_answer=user_answer,
            is_correct=is_correct,
        )

        # Record mistake if wrong
        if not is_correct:
            from apps.progress.services import record_mistake

            record_mistake(
                user=request.user,
                question=question,
                user_answer=user_answer,
                correct_answer=question.correct_answer,
                source="lesson_quiz",
            )

        safe_record_attempt(
            request.user,
            source="lesson_quiz",
            source_ref=f"quiz_answer:{answer.id}",
            skill=quiz_skill(question.type),
            is_correct=is_correct,
            score=1.0 if is_correct else 0.0,
            prompt=question.prompt,
            user_answer=user_answer,
            expected_answer=question.correct_answer,
            points=lambda: points_for_question(question),
        )
        # An unfinished quiz is a day of practice too.
        safe_check_streak(request.user)

        return Response(AnswerResultSerializer(answer).data)


class QuizCompleteView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, session_id):
        try:
            session = QuizSession.objects.select_related("lesson").get(
                pk=session_id,
                user=request.user,
            )
        except QuizSession.DoesNotExist:
            return Response(
                {"detail": "Quiz session not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        if session.completed_at is not None:
            return Response(
                {"detail": "This quiz is already completed."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        correct_count = session.answers.filter(is_correct=True).count()
        completed_at = timezone.now()
        source = f"quiz_session_{session.id}"
        awards = [Award(XPActivity.QUIZ_CORRECT, source, times=correct_count)]
        if correct_count == session.total_questions and session.total_questions > 0:
            awards.append(Award(XPActivity.QUIZ_PERFECT, source))

        # Completed together with its XP, or not at all: it can be completed only once.
        with transaction.atomic():
            # Conditional update so only one of two concurrent requests completes the session.
            claimed = QuizSession.objects.filter(pk=session.pk, completed_at__isnull=True).update(
                score=correct_count, completed_at=completed_at
            )
            if claimed != 1:
                return Response(
                    {"detail": "This quiz is already completed."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            recorded = record_activity(request.user, *awards)
            if not correct_count:
                # No XP, so record_activity looked for no badge of a finished quiz.
                check_badges(request.user, criteria_types=("quizzes_completed",))
        session.score = correct_count
        session.completed_at = completed_at

        return Response({**QuizCompleteSerializer(session).data, "xp_earned": recorded.xp})


class RandomQuizLessonView(APIView):
    """A random lesson with questions; one of conjugation prompts only is the drill, no quiz."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        lesson = random_row(
            course_only(Lesson.objects.filter(language=request.user.target_language), "topic__")
            .annotate(qc=Count("questions", filter=~Q(questions__type="conjugation")))
            .filter(qc__gt=0)
        )
        if not lesson:
            return Response({"detail": "No quizzes available."}, status=status.HTTP_404_NOT_FOUND)
        return Response({"lesson_id": lesson.id, "title": lesson.title})


class QuizHistoryView(generics.ListAPIView):
    serializer_class = QuizHistorySerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        return (
            QuizSession.objects.filter(user=self.request.user)
            .select_related("lesson")
            .order_by("-started_at", "-id")
        )
