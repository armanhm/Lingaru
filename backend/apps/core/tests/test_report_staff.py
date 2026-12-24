import pytest
from django.contrib.auth import get_user_model

pytestmark = pytest.mark.django_db

User = get_user_model()
LIST = "/admin/tcf-reports/"


def _make(username, **kw):
    return User.objects.create_user(
        username=username, email=f"{username}@example.com", password="pw12345!x", **kw
    )


@pytest.fixture
def staff_client(client):
    client.force_login(_make("boss", is_staff=True))
    return client


@pytest.fixture
def learner():
    return _make("lea", target_language="fr", tcf_target_nclc=7)


def test_staff_only(client, learner):
    for url in (LIST, f"{LIST}{learner.id}/"):
        response = client.get(url)
        assert response.status_code == 302
        assert response["Location"].startswith("/admin/login/")
    client.force_login(_make("plain"))
    assert client.get(LIST).status_code == 302
    assert client.get(f"{LIST}{learner.id}/").status_code == 302
    client.force_login(_make("boss", is_staff=True))
    assert client.get(LIST).status_code == 200
    assert client.get(f"{LIST}{learner.id}/").status_code == 200


def test_staff_list_only_tcf_learners(staff_client, learner):
    _make("nogoal", target_language="fr")
    _make("english", target_language="en", tcf_target_nclc=7)
    body = staff_client.get(LIST).content.decode()
    assert "lea" in body
    assert "nogoal" not in body
    assert "english" not in body


def test_staff_list_row(staff_client, learner):
    body = staff_client.get(LIST).content.decode()
    assert "NCLC 7" in body
    assert "no date" in body
    assert "?" in body
    assert "Not enough data" in body
    assert "not enough" in body
    assert chr(0x2014) not in body


def test_staff_detail_404_for_non_tcf(staff_client):
    other = _make("nogoal", target_language="fr")
    assert staff_client.get(f"{LIST}{other.id}/").status_code == 404
    assert staff_client.get(f"{LIST}99999/").status_code == 404


def test_staff_detail_renders(staff_client, learner):
    body = staff_client.get(f"{LIST}{learner.id}/").content.decode()
    for name in ("Listening", "Reading", "Writing", "Speaking"):
        assert name in body
    assert "about NCLC 7 to 8" in body
    assert chr(0x2014) not in body


def test_below_band_shows_no_nclc_range(staff_client, learner):
    from django.utils import timezone

    from apps.exam_prep.models import ExamSession

    for _ in range(6):
        ExamSession.objects.create(
            user=learner,
            section="CE",
            cefr_level="B2",
            completed_at=timezone.now(),
            score=2,
            max_score=10,
        )
    body = staff_client.get(f"{LIST}{learner.id}/").content.decode()
    assert "below B2" in body
    row = body.split("below B2", 1)[1].split("</td>", 1)[0]
    assert "about NCLC" not in row


def _test(user, level, score, **extra):
    from django.utils import timezone

    from apps.exam_prep.models import ExamExercise, ExamResponse, ExamSession

    session = ExamSession.objects.create(
        user=user,
        section="EE",
        cefr_level=level,
        completed_at=timezone.now(),
        score=score,
        max_score=20,
        **extra,
    )
    exercise = ExamExercise.objects.create(section="EE", cefr_level="B2", title="t")
    ExamResponse.objects.create(session=session, exercise=exercise, user_answer="a")


def test_staff_pages_say_to_confirm_and_how_many_are_full(staff_client, learner):
    _test(learner, "B2", 16, kind="exam_full", weight=3)
    assert "B2, to confirm" in staff_client.get(LIST).content.decode()
    body = staff_client.get(f"{LIST}{learner.id}/").content.decode()
    assert "<td>B2, to confirm, about NCLC 7 to 8</td>\n<td>1, of which 1 full</td>" in body
    # Sections without a full test give the count alone.
    assert "<td>?</td>\n<td>0</td>" in body

    _test(learner, "B2", 16, kind="exam_short", timed=False, weight=1)
    assert "to confirm" not in staff_client.get(LIST).content.decode()
    body = staff_client.get(f"{LIST}{learner.id}/").content.decode()
    assert "<td>B2, about NCLC 7 to 8</td>\n<td>2, of which 1 full</td>" in body
