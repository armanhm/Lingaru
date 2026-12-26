from django.db.models import Count, Q
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.params import count_param, text_field
from apps.core.sampling import random_rows
from apps.notes.constants import course_only

from .models import Lesson, Topic, VideoLesson, Vocabulary
from .serializers import (
    LessonDetailSerializer,
    TopicDetailSerializer,
    TopicListSerializer,
    VideoLessonSerializer,
    VocabularySerializer,
)

# The most words one request for random vocabulary gives: Speed round asks for two
# for each question, and its setting goes to 30 questions.
RANDOM_WORDS_MAX = 60


class TopicListView(generics.ListAPIView):
    serializer_class = TopicListSerializer
    permission_classes = (permissions.IsAuthenticated,)
    pagination_class = None

    def get_queryset(self):
        # Annotate lesson_count via a single COUNT() instead of
        # `source="lessons.count"` which fires one query per topic.
        return (
            course_only(Topic.objects.filter(language=self.request.user.target_language))
            .annotate(
                # Both counts join through lessons, so each needs distinct=True
                # or the completions join multiplies lesson_count.
                lesson_count_annotated=Count("lessons", distinct=True),
                completed_lessons_annotated=Count(
                    "lessons__completions",
                    filter=Q(lessons__completions__user=self.request.user),
                    distinct=True,
                ),
            )
            .order_by("order", "id")
        )


class TopicDetailView(generics.RetrieveAPIView):
    serializer_class = TopicDetailSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        return course_only(
            Topic.objects.filter(language=self.request.user.target_language)
        ).prefetch_related("lessons")


class RandomVocabularyView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        count = min(count_param(request, "count", 1, minimum=1), RANDOM_WORDS_MAX)
        single_word = request.query_params.get("single_word", "").lower() == "true"
        gendered = request.query_params.get("gendered", "").lower() == "true"
        qs = Vocabulary.objects.filter(language=request.user.target_language)
        if single_word:
            qs = qs.exclude(french__contains=" ").filter(french__regex=r"^.{3,}$")
        if gendered:
            qs = qs.filter(gender__in=["m", "f"])
        vocab = random_rows(qs, count)
        if count == 1:
            v = vocab[0] if vocab else None
            if not v:
                return Response({"detail": "No vocabulary available."}, status=404)
            return Response(VocabularySerializer(v).data)
        return Response(VocabularySerializer(vocab, many=True).data)


class LessonDetailView(generics.RetrieveAPIView):
    serializer_class = LessonDetailSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        return (
            Lesson.objects.filter(language=self.request.user.target_language)
            .select_related("topic", "video")
            .prefetch_related(
                "vocabulary",
                "grammar_rules",
                "reading_texts",
                "questions",
                "video__vocabulary",
                "video__expressions",
            )
        )


class LessonVideoView(APIView):
    """GET/POST /api/content/lessons/<pk>/video/

    GET , return the VideoLesson for this lesson (404 if none).
    POST, submit a YouTube URL to attach/replace the video.
           Triggers async processing. Staff or superuser only for POST.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, pk):
        try:
            lesson = Lesson.objects.get(pk=pk, language=request.user.target_language)
        except Lesson.DoesNotExist:
            return Response({"detail": "Lesson not found."}, status=status.HTTP_404_NOT_FOUND)

        try:
            video = lesson.video
        except VideoLesson.DoesNotExist:
            return Response(
                {"detail": "No video attached to this lesson."}, status=status.HTTP_404_NOT_FOUND
            )

        return Response(VideoLessonSerializer(video).data)

    def post(self, request, pk):
        if not (request.user.is_staff or request.user.is_superuser):
            return Response(
                {"detail": "Only staff can attach videos to lessons."},
                status=status.HTTP_403_FORBIDDEN,
            )

        youtube_url = text_field(request, "youtube_url")
        if not youtube_url:
            return Response(
                {"detail": "youtube_url is required."}, status=status.HTTP_400_BAD_REQUEST
            )
        if len(youtube_url) > VideoLesson._meta.get_field("youtube_url").max_length:
            return Response(
                {"detail": "youtube_url is too long."}, status=status.HTTP_400_BAD_REQUEST
            )

        # Not scoped to the staff member's own target_language: staff manage the
        # lessons of both languages. The video takes the language of its lesson.
        try:
            lesson = Lesson.objects.get(pk=pk)
        except Lesson.DoesNotExist:
            return Response({"detail": "Lesson not found."}, status=status.HTTP_404_NOT_FOUND)

        # Create or update
        video, created = VideoLesson.objects.update_or_create(
            lesson=lesson,
            defaults={
                "youtube_url": youtube_url,
                "language": lesson.language,
                "status": "pending",
                "error_message": "",
                "youtube_id": "",
                "title": "",
                "thumbnail_url": "",
                "transcript_fr": "",
                "transcript_en": "",
            },
        )

        # Trigger async processing
        from apps.content.tasks import process_video_lesson

        process_video_lesson.delay(video.pk)

        return Response(
            VideoLessonSerializer(video).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )
