"""Query-count regression for the exam prep hub (issue #94): it used to
run a COUNT and a progress lookup for each of the four sections."""

from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from apps.exam_prep.models import ExamExercise, ExamProgress, ExamSession

User = get_user_model()


@pytest.mark.django_db
def test_hub_is_four_queries(django_assert_num_queries):
    user = User.objects.create_user(
        username="exam_reader", email="er@example.com", password="x", target_language="fr"
    )
    other = User.objects.create_user(
        username="exam_other", email="eo@example.com", password="x", target_language="fr"
    )
    for i, section in enumerate(["CE", "CE", "CE", "CO", "EE", "EE"]):
        ExamExercise.objects.create(
            section=section, cefr_level="B1", title=f"Ex {i}", order=i, language="fr"
        )
    ExamExercise.objects.create(section="CE", cefr_level="B1", title="Off", is_active=False)
    ExamExercise.objects.create(section="CE", cefr_level="B1", title="En", language="en")
    ExamProgress.objects.create(
        user=user, section="CE", sessions_completed=3, best_score_pct=80, estimated_cefr_level="B1"
    )
    ExamProgress.objects.create(user=other, section="CO", sessions_completed=9)
    running = None
    for owner in (user, other):
        made = ExamSession.objects.create(
            user=owner,
            section="CE" if owner == user else "CO",
            mode="mock",
            kind="exam_short",
            language="fr",
            deadline_at=timezone.now() + timedelta(minutes=10),
        )
        running = made if owner == user else running
    client = APIClient()
    client.force_authenticate(user)

    with django_assert_num_queries(4):
        response = client.get("/api/exam-prep/hub/")

    assert response.status_code == 200
    remaining = response.data["sections"][1]["unfinished_exam"].pop("remaining_seconds")
    # Ten minutes, less the time the test itself has taken.
    assert 590 <= remaining <= 600
    assert response.data == {
        "sections": [
            {
                "code": "CO",
                "label": "Compréhension orale",
                "exercise_count": 1,
                "sessions_completed": 0,
                "best_score_pct": 0,
                "estimated_cefr": "",
                "exam_short_available": True,
                "unfinished_exam": None,
                "exam_mode": {"max_questions": 15, "seconds_per_question": 60},
                "training_available": True,
            },
            {
                "code": "CE",
                "label": "Compréhension écrite",
                "exercise_count": 3,
                "sessions_completed": 3,
                "best_score_pct": 80,
                "estimated_cefr": "B1",
                "exam_short_available": True,
                "unfinished_exam": {
                    "session_id": running.id,
                    "kind": "exam_short",
                    "deadline_at": running.deadline_at,
                    "timed": True,
                    "paused": False,
                },
                "exam_mode": {"max_questions": 15, "seconds_per_question": 90},
                "training_available": True,
            },
            {
                "code": "EE",
                "label": "Expression écrite",
                "exercise_count": 2,
                "sessions_completed": 0,
                "best_score_pct": 0,
                "estimated_cefr": "",
                "exam_short_available": False,
                "unfinished_exam": None,
                "training_available": False,
                "unfinished_training": None,
                "last_training": None,
                "exam_mode": {
                    "full_seconds": 3600,
                    "tasks": [
                        {"task_number": 1, "word_min": 60, "word_max": 120, "seconds": 900},
                        {"task_number": 2, "word_min": 120, "word_max": 150, "seconds": 1200},
                        {"task_number": 3, "word_min": 120, "word_max": 180, "seconds": 1500},
                    ],
                },
            },
            {
                "code": "EO",
                "label": "Expression orale",
                "exercise_count": 0,
                "sessions_completed": 0,
                "best_score_pct": 0,
                "estimated_cefr": "",
                "exam_short_available": False,
                "unfinished_exam": None,
            },
        ]
    }
