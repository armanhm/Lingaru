import hashlib
import logging

from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from services.tts.service import get_or_create_audio
from services.stt.groq_whisper import GroqWhisperProvider
from services.stt.scoring import calculate_accuracy, generate_feedback
from apps.core.attempts import new_ref, safe_record_attempt
from apps.core.sampling import random_row
from apps.core.tagging import points_for_missed_words
from apps.core.uploads import create_with_file
from apps.gamification.constants import XPActivity
from apps.gamification.services import Award, record_activity
from config.logging_setup import without_text
from .dictation import is_course_clip
from .models import AudioClip, PronunciationAttempt
from apps.content.models import Vocabulary
from apps.exam_prep.models import ExamExercise
from .serializers import (
    TTSRequestSerializer,
    AudioClipSerializer,
    PronunciationCheckSerializer,
    PronunciationResultSerializer,
    TranscribeSerializer,
    DictationCheckRequestSerializer,
)

logger = logging.getLogger(__name__)


def _speech_unavailable() -> Response:
    """The reply when the speech service fails; what it said is in the log only."""
    return Response(
        {"detail": "Speech recognition failed. Please try again."},
        status=status.HTTP_503_SERVICE_UNAVAILABLE,
    )


class TTSView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = TTSRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        text = serializer.validated_data["text"]
        language = serializer.validated_data.get("language") or request.user.target_language

        try:
            clip = get_or_create_audio(text=text, language=language)
        except Exception as exc:
            # The type only: a provider error can quote the text it was given.
            logger.warning("TTS failed: %s", type(exc).__name__)
            return Response(
                {"detail": "Audio is unavailable right now. Please try again."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        return Response(
            AudioClipSerializer(clip, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


class PronunciationCheckView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = PronunciationCheckSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        audio_file = serializer.validated_data["audio"]
        expected_text = serializer.validated_data["expected_text"]
        vocabulary_id = serializer.validated_data.get("vocabulary_id")
        language = request.user.target_language
        if vocabulary_id:
            word_language = (
                Vocabulary.objects.filter(pk=vocabulary_id)
                .values_list("language", flat=True)
                .first()
            )
            language = word_language or language
            if word_language is None:
                # The word is gone since the page showed it: the attempt is kept without it.
                vocabulary_id = None

        # Transcribe, GroqWhisperProvider reads the file internally
        try:
            stt = GroqWhisperProvider()
            stt_result = stt.transcribe(audio_file=audio_file, language=language)
        except Exception as exc:
            logger.error("Pronunciation STT failed: %s", without_text(exc))
            return _speech_unavailable()
        audio_file.seek(0)  # reset stream for saving the attempt below

        # Score
        accuracy = calculate_accuracy(expected_text, stt_result.transcription)
        feedback = generate_feedback(accuracy, expected_text, stt_result.transcription)

        # Save attempt
        attempt = create_with_file(
            PronunciationAttempt,
            user=request.user,
            vocabulary_id=vocabulary_id,
            expected_text=expected_text,
            audio_file=audio_file,
            transcription=stt_result.transcription,
            accuracy_score=accuracy,
            feedback=feedback,
        )

        # One award per phrase per day; retries of the same phrase add attempts, not XP.
        phrase_key = hashlib.sha1(
            expected_text.strip().lower().encode(), usedforsecurity=False
        ).hexdigest()[:16]
        source = f"pronunciation_{phrase_key}_{timezone.localdate().isoformat()}"
        record_activity(request.user, Award(XPActivity.PRONUNCIATION, source))

        safe_record_attempt(
            request.user,
            source="pronunciation",
            source_ref=f"pronunciation:{attempt.id}",
            skill="speaking",
            is_correct=accuracy >= 0.9,
            score=accuracy,
            prompt=expected_text,
            user_answer=stt_result.transcription,
            expected_answer=expected_text,
            points=lambda: points_for_missed_words(
                expected_text, stt_result.transcription, accuracy >= 0.9
            ),
        )

        return Response(
            PronunciationResultSerializer(attempt).data,
            status=status.HTTP_200_OK,
        )


class TranscribeView(APIView):
    """STT only: no LLM turn, no TTS, nothing persisted."""

    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "transcribe"

    def post(self, request):
        serializer = TranscribeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        audio_file = serializer.validated_data["audio"]
        language = request.user.target_language
        exercise_id = serializer.validated_data.get("exercise_id")
        if exercise_id:
            exercise_language = (
                ExamExercise.objects.filter(pk=exercise_id)
                .values_list("language", flat=True)
                .first()
            )
            language = exercise_language or language

        try:
            result = GroqWhisperProvider().transcribe(audio_file=audio_file, language=language)
        except Exception as exc:
            logger.error("Transcribe STT failed: %s", without_text(exc))
            return _speech_unavailable()
        return Response({"transcription": result.transcription}, status=status.HTTP_200_OK)


class DictationStartView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        # Pick a random vocabulary item that has an example sentence
        language = request.user.target_language
        vocab = random_row(
            Vocabulary.objects.filter(language=language).exclude(example_sentence="")
        )

        if vocab is None:
            return Response(
                {"detail": "No sentences available for dictation."},
                status=status.HTTP_404_NOT_FOUND,
            )

        sentence = vocab.example_sentence
        clip = get_or_create_audio(text=sentence, language=language)

        return Response({
            "sentence_id": vocab.id,
            "audio_clip": AudioClipSerializer(
                clip, context={"request": request},
            ).data,
        })


class DictationCheckView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = DictationCheckRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        clip_id = serializer.validated_data["audio_clip_id"]
        user_text = serializer.validated_data["user_text"]

        try:
            clip = AudioClip.objects.get(pk=clip_id)
        except AudioClip.DoesNotExist:
            clip = None
        if clip is None or not is_course_clip(clip):
            return Response(
                {"detail": "Audio clip not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        expected = clip.text_content
        accuracy = calculate_accuracy(expected, user_text)
        is_correct = accuracy >= 0.9
        feedback = generate_feedback(accuracy, expected, user_text)

        # One award per clip per day.
        source = f"dictation_clip_{clip.id}_{timezone.localdate().isoformat()}"
        recorded = record_activity(request.user, Award(XPActivity.DICTATION, source))

        safe_record_attempt(
            request.user,
            source="dictation",
            source_ref=new_ref("dictation"),
            skill="listening",
            is_correct=is_correct,
            score=accuracy,
            prompt=expected,
            user_answer=user_text,
            expected_answer=expected,
            points=lambda: points_for_missed_words(expected, user_text, is_correct),
        )

        return Response({
            "correct": is_correct,
            "expected": expected,
            "user_text": user_text,
            "accuracy": accuracy,
            "feedback": feedback,
            "xp_earned": recorded.xp,
        })
