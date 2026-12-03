from datetime import timedelta
from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.followups.limits import DAILY_LIMIT, FAILED_DAILY_LIMIT, KEEP_DAYS, STALE_SECONDS
from apps.core.models import Attempt, DailySession, FollowUp, MapPoint, ReviewSession
from apps.core.sessions.builder import session_date
from apps.core.tasks import delete_old_followups
from apps.discover.models import DiscoverCard

User = get_user_model()

URL = "/api/core/followups/"
DELAY = "apps.core.followups.views.run_followup_task.delay"

ITEMS = [
    {
        "id": "q1",
        "kind": "mcq",
        "prompt": "Choisissez",
        "options": ["a", "b", "c"],
        "correct": "b",
        "explanation": "Because b.",
        "points": ["grammar:x"],
        "skill": "structures",
    },
    {
        "id": "q2",
        "kind": "mcq",
        "prompt": "Autre",
        "options": ["a", "b"],
        "correct": "a",
        "explanation": "x",
        "points": [],
        "skill": "structures",
    },
]
PRACTICE = [
    {
        "id": "1",
        "kind": "mcq",
        "prompt": "P1",
        "options": ["x", "y"],
        "correct": "y",
        "explanation": "Because y.",
    },
    {
        "id": "2",
        "kind": "mcq",
        "prompt": "P2",
        "options": ["x", "y"],
        "correct": "x",
        "explanation": "e2",
    },
]


def _user(name, **kw):
    kw.setdefault("target_language", "fr")
    return User.objects.create_user(
        username=name, email=f"{name}@example.com", password="pw12345!x", **kw
    )


def _client(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.fixture
def user(db):
    return _user("learner")


@pytest.fixture
def session(user):
    return DailySession.objects.create(
        user=user, date=session_date(user), status="fallback", items=ITEMS
    )


def _ask(client, session, **extra):
    body = {
        "session_kind": "daily",
        "session_id": session.id,
        "item_id": "q1",
        "kind": "ask",
        "question": "Why?",
        **extra,
    }
    return client.post(URL, body, format="json")


def test_create_returns_201_and_starts_the_task(user, session, django_capture_on_commit_callbacks):
    with patch(DELAY) as delay, django_capture_on_commit_callbacks(execute=True):
        response = _ask(_client(user), session)
    assert response.status_code == 201
    assert response.data["remaining"] == DAILY_LIMIT - 1 == 9
    assert response.data["status"] == "pending"
    assert response.data["item_id"] == "q1"
    followup = FollowUp.objects.get()
    assert followup.daily_session == session
    assert response.data["id"] == followup.id
    delay.assert_called_once_with(followup.id)


def test_create_on_a_review_session(user):
    review = ReviewSession.objects.create(
        user=user, date=timezone.localdate(), mode="due", items=ITEMS
    )
    with patch(DELAY):
        response = _client(user).post(
            URL,
            {
                "session_kind": "review",
                "session_id": review.id,
                "item_id": None,
                "kind": "ask",
                "question": "What is this text?",
            },
            format="json",
        )
    assert response.status_code == 201
    assert FollowUp.objects.get().review_session == review
    assert FollowUp.objects.get().hint is False


def test_hint_set_only_for_unanswered_item(user, session):
    session.answers = {"q2": {"given": "a", "correct": True}}
    session.save()
    client = _client(user)
    hints = {}
    for item_id in ("q1", "q2", None):
        with patch(DELAY):
            assert _ask(client, session, item_id=item_id).status_code == 201
        hints[item_id] = FollowUp.objects.latest("id").hint
        FollowUp.objects.all().delete()
    assert hints == {"q1": True, "q2": False, None: False}


def test_other_learners_session_404(user, session, django_capture_on_commit_callbacks):
    other = _user("other")
    with patch(DELAY) as delay, django_capture_on_commit_callbacks(execute=True):
        response = _ask(_client(other), session)
    assert response.status_code == 404
    delay.assert_not_called()


def test_unknown_item_404(user, session):
    with patch(DELAY):
        assert _ask(_client(user), session, item_id="nope").status_code == 404


def test_daily_limit_429(user, session, django_capture_on_commit_callbacks):
    for _ in range(DAILY_LIMIT):
        FollowUp.objects.create(
            user=user, daily_session=session, kind="ask", question="q", status="done"
        )
    with patch(DELAY) as delay, django_capture_on_commit_callbacks(execute=True):
        response = _ask(_client(user), session)
    assert response.status_code == 429
    assert response.data["code"] == "daily_limit"
    assert response.data["detail"]
    delay.assert_not_called()


def test_second_ask_while_running_is_refused(user, session):
    client = _client(user)
    with patch(DELAY):
        assert _ask(client, session).status_code == 201
        response = _ask(client, session)
    assert response.status_code == 429
    assert response.data["code"] == "running"
    assert FollowUp.objects.count() == 1


def test_failed_does_not_use_a_question(user, session):
    FollowUp.objects.create(
        user=user, daily_session=session, kind="ask", question="q", status="failed"
    )
    with patch(DELAY):
        response = _ask(_client(user), session)
    assert response.status_code == 201
    assert response.data["remaining"] == 9


def test_failed_followups_capped_at_ten_a_day(user, session, django_capture_on_commit_callbacks):
    for _ in range(FAILED_DAILY_LIMIT):
        FollowUp.objects.create(
            user=user, daily_session=session, kind="ask", question="q", status="failed", ai_calls=0
        )
    with patch(DELAY):
        response = _ask(_client(user), session)
    assert response.status_code == 201
    assert response.data["remaining"] == DAILY_LIMIT - 1
    FollowUp.objects.all().delete()
    for _ in range(FAILED_DAILY_LIMIT):
        FollowUp.objects.create(
            user=user, daily_session=session, kind="ask", question="q", status="failed", ai_calls=1
        )
    with patch(DELAY) as delay, django_capture_on_commit_callbacks(execute=True):
        response = _ask(_client(user), session)
    assert response.status_code == 429
    assert response.data["code"] == "daily_limit"
    assert response.data["detail"] == f"You have used your {DAILY_LIMIT} follow-ups for today."
    delay.assert_not_called()
    listed = _client(user).get(URL, {"session_kind": "daily", "session_id": session.id})
    assert listed.data["remaining"] == 0


# Transactional: the view's atomic block really commits, so eager Celery runs before the reply.
@pytest.mark.django_db(transaction=True)
def test_created_body_is_fresh_after_an_eager_run(user, session):
    def finish(followup_id):
        FollowUp.objects.filter(pk=followup_id).update(status="done", answer="Fast.")

    with patch(DELAY, side_effect=finish):
        response = _ask(_client(user), session)
    assert response.status_code == 201
    assert response.data["status"] == "done"
    assert response.data["answer"] == "Fast."


def test_question_too_long_400(user, session):
    with patch(DELAY):
        assert _ask(_client(user), session, question="x" * 301).status_code == 400
        assert _ask(_client(user), session, question="   ").status_code == 400
        assert _ask(_client(user), session, question="x" * 300).status_code == 201


def test_more_needs_item(user, session):
    client = _client(user)
    with patch(DELAY):
        assert _ask(client, session, kind="more", item_id=None, question="").status_code == 400
        assert _ask(client, session, kind="more", question="").status_code == 201
    assert FollowUp.objects.get().kind == "more"


def test_bad_body_400(user, session):
    with patch(DELAY):
        response = _client(user).post(URL, {"session_kind": "x"}, format="json")
    assert response.status_code == 400


def test_stale_row_is_shown_as_failed(user, session):
    fu = FollowUp.objects.create(
        user=user, daily_session=session, kind="ask", question="q", status="running"
    )
    FollowUp.objects.filter(pk=fu.pk).update(
        created_at=timezone.now() - timedelta(seconds=STALE_SECONDS + 5)
    )
    response = _client(user).get(f"{URL}{fu.id}/")
    assert response.data["status"] == "failed"
    done = FollowUp.objects.create(
        user=user, daily_session=session, kind="ask", question="q", status="done"
    )
    FollowUp.objects.filter(pk=done.pk).update(
        created_at=timezone.now() - timedelta(seconds=STALE_SECONDS + 5)
    )
    assert _client(user).get(f"{URL}{done.id}/").data["status"] == "done"


def test_get_is_owner_only(user, session):
    fu = FollowUp.objects.create(user=user, daily_session=session, kind="ask", question="q")
    assert _client(_user("other")).get(f"{URL}{fu.id}/").status_code == 404
    assert _client(user).get(f"{URL}{fu.id}/").status_code == 200


def test_list_for_a_session(user, session):
    a = FollowUp.objects.create(
        user=user, daily_session=session, kind="ask", question="1", status="done"
    )
    b = FollowUp.objects.create(
        user=user, daily_session=session, kind="ask", question="2", status="done"
    )
    FollowUp.objects.create(
        user=user,
        kind="ask",
        question="other",
        status="done",
        review_session=ReviewSession.objects.create(
            user=user, date=timezone.localdate(), mode="due"
        ),
    )
    response = _client(user).get(URL, {"session_kind": "daily", "session_id": session.id})
    assert response.status_code == 200
    assert [f["id"] for f in response.data["followups"]] == [a.id, b.id]
    assert response.data["remaining"] == 7
    assert (
        _client(_user("other"))
        .get(URL, {"session_kind": "daily", "session_id": session.id})
        .status_code
        == 404
    )
    assert _client(user).get(URL, {"session_kind": "daily"}).status_code == 400


def _done(user, session, **kw):
    return FollowUp.objects.create(
        user=user,
        daily_session=session,
        item_id="q1",
        kind="more",
        question="",
        status="done",
        practice=PRACTICE,
        **kw,
    )


def test_payload_hides_correct(user, session):
    fu = _done(user, session)
    data = _client(user).get(f"{URL}{fu.id}/").data
    assert [p["id"] for p in data["practice"]] == ["1", "2"]
    for p in data["practice"]:
        assert "correct" not in p and "explanation" not in p and "answer" not in p
    assert set(data) >= {
        "id",
        "item_id",
        "kind",
        "question",
        "hint",
        "status",
        "steps",
        "answer",
        "blocks",
        "practice",
        "remaining",
    }
    _client(user).post(f"{URL}{fu.id}/answer/", {"number": "1", "answer": "x"}, format="json")
    data = _client(user).get(f"{URL}{fu.id}/").data
    assert data["practice"][0]["answer"]["correct"] is False
    assert "answer" not in data["practice"][1]


def test_practice_answer_records_attempt_once(user, session):
    MapPoint.objects.create(key="grammar:x", kind="grammar", label_fr="X")
    fu = _done(user, session)
    client = _client(user)
    url = f"{URL}{fu.id}/answer/"
    first = client.post(url, {"number": "1", "answer": "y"}, format="json")
    assert first.status_code == 200
    assert first.data == {"correct": True, "expected": "y", "explanation": "Because y."}
    attempt = Attempt.objects.get(source="core_followup")
    assert attempt.source_ref == f"followup:{fu.id}:1"
    assert attempt.skill == "structures"
    assert [p.key for p in attempt.points.all()] == ["grammar:x"]
    second = client.post(url, {"number": "1", "answer": "x"}, format="json")
    assert second.data == first.data
    assert Attempt.objects.filter(source="core_followup").count() == 1
    fu.refresh_from_db()
    assert fu.practice_answers["1"]["given"] == "y"


def test_practice_answer_validation(user, session):
    fu = _done(user, session)
    client = _client(user)
    url = f"{URL}{fu.id}/answer/"
    assert client.post(url, {"number": "9", "answer": "y"}, format="json").status_code == 404
    assert client.post(url, {"number": "1", "answer": 5}, format="json").status_code == 400
    assert client.post(url, {"number": "1"}, format="json").status_code == 400
    assert (
        _client(_user("other")).post(url, {"number": "1", "answer": "y"}, format="json").status_code
        == 404
    )
    pending = FollowUp.objects.create(user=user, daily_session=session, kind="ask", question="q")
    assert (
        client.post(
            f"{URL}{pending.id}/answer/", {"number": "1", "answer": "y"}, format="json"
        ).status_code
        == 404
    )


def test_non_french_learner_404(db):
    learner = _user("en", target_language="en")
    assert _client(learner).get(URL, {"session_kind": "daily", "session_id": 1}).status_code == 404
    assert _client(learner).post(URL, {}, format="json").status_code == 404


def test_delete_old_followups(user, session):
    old = FollowUp.objects.create(user=user, daily_session=session, kind="ask", question="q")
    new = FollowUp.objects.create(user=user, daily_session=session, kind="ask", question="q")
    FollowUp.objects.filter(pk=old.pk).update(
        created_at=timezone.now() - timedelta(days=KEEP_DAYS + 1)
    )
    assert delete_old_followups() == 1
    assert list(FollowUp.objects.all()) == [new]


def test_followups_deleted_with_session(user, session):
    _done(user, session)
    session.delete()
    assert FollowUp.objects.count() == 0


def test_beat_entry():
    from celery.schedules import crontab
    from django.conf import settings

    entry = settings.CELERY_BEAT_SCHEDULE["core-delete-old-followups"]
    assert entry["task"] == "core.delete_old_followups"
    assert entry["schedule"] == crontab(hour=4, minute=40)


# Step arguments while the answer is still open (Ruling 14)


def _steps():
    return [
        {"tool": "dictionary", "arg": "le marché", "done": True},
        {"tool": "map_point", "arg": "word:marché", "done": True},
        {"tool": "dictionary", "arg": "chaise", "done": True},
    ]


@pytest.fixture
def text_session(user):
    article = DiscoverCard.objects.create(
        type="news",
        language="fr",
        title="Le marché",
        content_json={
            "article_fr": "Le marché ouvre.",
            "article_en": "The market opens.",
            "key_vocabulary": [{"fr": "le marché", "en": "the market"}],
        },
    )
    items = [{**ITEMS[0], "prompt": "Translate: le marché", "options": ["the market", "the rain"]}]
    return DailySession.objects.create(
        user=user, date=session_date(user), status="full", article=article, items=items
    )


def _args(data):
    return [s["arg"] for s in data["steps"]]


def test_hint_thread_shows_no_step_args_until_answered(user, session):
    fu = FollowUp.objects.create(
        user=user,
        daily_session=session,
        item_id="q1",
        kind="ask",
        question="q",
        hint=True,
        status="running",
        steps=[
            {"tool": "dictionary", "arg": "b", "done": True},
            {"tool": "conjugate", "arg": "aller", "done": False},
        ],
    )
    data = _client(user).get(f"{URL}{fu.id}/").data
    assert _args(data) == ["", ""]
    assert [s["tool"] for s in data["steps"]] == ["dictionary", "conjugate"]
    listed = _client(user).get(URL, {"session_kind": "daily", "session_id": session.id}).data
    assert _args(listed["followups"][0]) == ["", ""]
    session.answers = {"q1": {"given": "b", "correct": True}}
    session.save()
    assert _args(_client(user).get(f"{URL}{fu.id}/").data) == ["b", "aller"]
    fu.refresh_from_db()
    assert _args({"steps": fu.steps}) == ["b", "aller"]


def test_text_thread_hides_args_naming_an_open_word(user, text_session):
    fu = FollowUp.objects.create(
        user=user,
        daily_session=text_session,
        item_id="",
        kind="ask",
        question="q",
        status="done",
        steps=_steps(),
    )
    client = _client(user)
    assert _args(client.get(f"{URL}{fu.id}/").data) == ["", "", "chaise"]
    listed = client.get(URL, {"session_kind": "daily", "session_id": text_session.id}).data
    assert _args(listed["followups"][0]) == ["", "", "chaise"]
    text_session.answers = {"q1": {"given": "the market", "correct": True}}
    text_session.save()
    assert _args(client.get(f"{URL}{fu.id}/").data) == ["le marché", "word:marché", "chaise"]


def test_answered_question_thread_hides_args_naming_another_open_word(user, text_session):
    text_session.items = [*text_session.items, {**ITEMS[1], "id": "q9"}]
    text_session.answers = {"q9": {"given": "a", "correct": True}}
    text_session.save()
    fu = FollowUp.objects.create(
        user=user,
        daily_session=text_session,
        item_id="q9",
        kind="ask",
        question="q",
        status="done",
        steps=_steps(),
    )
    assert _args(_client(user).get(f"{URL}{fu.id}/").data) == ["", "", "chaise"]
