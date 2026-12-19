"""Query-count regression for the exam prep hub (issue #94): it used to
run a COUNT and a progress lookup for each of the four sections."""

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.exam_prep.models import ExamExercise, ExamProgress

User = get_user_model()


@pytest.mark.django_db
def test_hub_is_two_queries(django_assert_num_queries):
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
    client = APIClient()
    client.force_authenticate(user)

    with django_assert_num_queries(2):
        response = client.get("/api/exam-prep/hub/")

    assert response.status_code == 200
    assert response.data == {
        "sections": [
            {
                "code": "CO",
                "label": "Compréhension orale",
                "exercise_count": 1,
                "sessions_completed": 0,
                "best_score_pct": 0,
                "estimated_cefr": "",
            },
            {
                "code": "CE",
                "label": "Compréhension écrite",
                "exercise_count": 3,
                "sessions_completed": 3,
                "best_score_pct": 80,
                "estimated_cefr": "B1",
            },
            {
                "code": "EE",
                "label": "Expression écrite",
                "exercise_count": 2,
                "sessions_completed": 0,
                "best_score_pct": 0,
                "estimated_cefr": "",
            },
            {
                "code": "EO",
                "label": "Expression orale",
                "exercise_count": 0,
                "sessions_completed": 0,
                "best_score_pct": 0,
                "estimated_cefr": "",
            },
        ]
    }
