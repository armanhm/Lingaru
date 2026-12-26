from rest_framework import serializers

from .exam_mode import shown_options
from .models import ExamExercise, ExamResponse, ExamSession
from .training import question_tip


class ExerciseListSerializer(serializers.ModelSerializer):
    """An exercise of the section page. The context gives the ids the learner's next
    session takes (`taken`)."""

    question_count = serializers.SerializerMethodField()
    in_next_session = serializers.SerializerMethodField()

    class Meta:
        model = ExamExercise
        fields = (
            "id",
            "title",
            "section",
            "cefr_level",
            "time_limit_seconds",
            "question_count",
            "in_next_session",
        )

    def get_question_count(self, obj):
        questions = obj.content.get("questions", [])
        return len(questions)

    def get_in_next_session(self, obj):
        return obj.id in self.context["taken"]


class ExerciseDetailSerializer(serializers.ModelSerializer):
    """An exercise of a practice session, whose id the context gives (`session_id`).

    With `training` in the context, each question has its `tip`.
    """

    content = serializers.SerializerMethodField()

    class Meta:
        model = ExamExercise
        fields = (
            "id",
            "title",
            "section",
            "cefr_level",
            "instructions_fr",
            "instructions_en",
            "content",
            "time_limit_seconds",
        )

    def get_content(self, obj):
        content = obj.content or {}
        if not content.get("questions"):
            return content
        session_id = self.context["session_id"]
        questions = [
            {**q, "options": shown_options(session_id, obj.id, i, q)}
            for i, q in enumerate(content["questions"])
        ]
        if self.context.get("training"):
            for q in questions:
                q["tip"] = question_tip(obj.section, q.get("prompt", ""))
        return {**content, "questions": questions}


class SessionStartSerializer(serializers.Serializer):
    section = serializers.ChoiceField(choices=["CO", "CE", "EE", "EO"])
    cefr_level = serializers.ChoiceField(
        choices=["A1", "A2", "B1", "B2", "C1", "C2"], required=False
    )
    mode = serializers.ChoiceField(choices=["practice", "mock"], default="practice")
    kind = serializers.ChoiceField(
        choices=["practice", "exam_short", "exam_full", "training"], default="practice"
    )
    # Writing exam of one task only, and writing training.
    task_number = serializers.IntegerField(min_value=1, max_value=3, required=False)
    # Exam only: an untimed exam has no deadline.
    timed = serializers.BooleanField(default=True)

    def validate(self, attrs):
        # An exam draws across levels, and so does writing in training; a practice
        # session still needs one.
        kind, writing = attrs["kind"], attrs["section"] == "EE"
        by_level = kind == "practice" or (kind == "training" and not writing)
        if by_level and not attrs.get("cefr_level"):
            raise serializers.ValidationError({"cefr_level": ["This field is required."]})
        one_task = kind in ("exam_short", "training") and writing
        if one_task and "task_number" not in attrs:
            raise serializers.ValidationError({"task_number": ["This field is required."]})
        return attrs


class RespondSerializer(serializers.Serializer):
    exercise_id = serializers.IntegerField()
    question_index = serializers.IntegerField(min_value=0)
    answer = serializers.CharField()


class DraftSerializer(serializers.Serializer):
    exercise_id = serializers.IntegerField()
    # Kept as typed. Its length is checked by save_draft, which has its own code for it.
    text = serializers.CharField(allow_blank=True, trim_whitespace=False)
    seq = serializers.IntegerField(min_value=1, max_value=2_147_483_647)


class UnblockSerializer(serializers.Serializer):
    exercise_id = serializers.IntegerField()
    # Its length is checked by the view, with the code a draft gets.
    text = serializers.CharField(allow_blank=True, trim_whitespace=False)


class ResponseResultSerializer(serializers.ModelSerializer):
    class Meta:
        model = ExamResponse
        fields = ("is_correct", "score", "max_score", "ai_feedback", "question_index")


class SessionCompleteSerializer(serializers.ModelSerializer):
    percentage = serializers.SerializerMethodField()
    cefr_estimate = serializers.SerializerMethodField()

    class Meta:
        model = ExamSession
        fields = (
            "id",
            "section",
            "cefr_level",
            "mode",
            "score",
            "max_score",
            "percentage",
            "cefr_estimate",
            "started_at",
            "completed_at",
        )

    def get_percentage(self, obj):
        if obj.max_score and obj.max_score > 0:
            return round((obj.score / obj.max_score) * 100, 1)
        return 0

    def get_cefr_estimate(self, obj):
        from .scoring import score_to_cefr

        pct = self.get_percentage(obj)
        return score_to_cefr(pct)


class SessionHistorySerializer(serializers.ModelSerializer):
    percentage = serializers.SerializerMethodField()

    class Meta:
        model = ExamSession
        fields = (
            "id",
            "section",
            "cefr_level",
            "mode",
            "score",
            "max_score",
            "percentage",
            "started_at",
            "completed_at",
        )

    def get_percentage(self, obj):
        # A writing test is listed while its tasks are still being graded: no score yet.
        if obj.score is None:
            return None
        if obj.max_score and obj.max_score > 0:
            return round((obj.score / obj.max_score) * 100, 1)
        return 0
