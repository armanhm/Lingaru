"""Deleting an account leaves nothing of the learner behind and touches nobody else."""

import logging
import os
import re
import threading
import time
from datetime import timedelta
from io import StringIO

import pytest
from django.contrib.admin.models import LogEntry
from django.contrib.auth import get_user_model
from django.contrib.sessions.backends.db import SessionStore
from django.contrib.sessions.models import Session
from django.core.cache import cache
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.core.management import call_command
from django.db import IntegrityError, OperationalError, connection
from django.test import Client
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.assistant.models import Conversation, Message
from apps.core.sessions.builder import learner_ai_used, take_learner_ai_call
from apps.core.uploads import create_with_file
from apps.documents.models import Document, DocumentChunk
from apps.documents.tasks import process_document_task
from apps.exam_prep.models import ExamResponse, ExamSession
from apps.exam_prep.tasks import close_expired_exam_sessions, grade_response
from apps.exam_prep.writing import finalize_writing
from apps.media.models import AudioClip
from apps.users import account_deletion, leftover_files
from apps.users.account_deletion import StaffAccount, delete_account
from apps.users.data_map import SHARED, TABLES
from apps.users.models import LeftoverFile
from apps.users.tasks import remove_leftover_files
from services.memory.context import context_cache_keys
from tests.factories import DEFAULT_PASSWORD, UserFactory

from .full_learner import Course, full_learner

URL = "/api/users/me/delete/"
User = get_user_model()

# Real commits: what happens after one is half of the matter.
pytestmark = pytest.mark.django_db(transaction=True)


@pytest.fixture(autouse=True)
def _media(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path


@pytest.fixture
def course():
    return Course()


@pytest.fixture
def staff():
    return UserFactory(username="chief", is_staff=True)


@pytest.fixture
def ada(course, staff):
    return full_learner(course, "ada", staff=staff, telegram_id=4242)


@pytest.fixture
def ben(course, staff):
    return full_learner(course, "ben", staff=staff)


def signed_in(user):
    """A client with a real token, as the app has."""
    client = APIClient()
    refresh = RefreshToken.for_user(user)
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {refresh.access_token}")
    client.refresh_token = str(refresh)
    return client


def rows_of(user_id):
    return {t.model: t.rows(user_id).count() for t in TABLES}


def files_on_disk():
    root = default_storage.base_location
    found = {}
    for folder in default_storage.listdir("")[0]:
        for name in default_storage.listdir(folder)[1]:
            with open(f"{root}/{folder}/{name}", "rb") as file:
                found[f"{folder}/{name}"] = file.read()
    return found


def shared_counts():
    from django.apps import apps

    skip = {"sessions.Session", "contenttypes.ContentType", "users.LeftoverFile"}
    return {label: apps.get_model(label).objects.count() for label in SHARED if label not in skip}


# What goes


def test_the_test_learner_has_something_in_every_table(ada):
    assert [model for model, count in rows_of(ada.pk).items() if not count] == []


def test_every_row_and_file_goes_and_the_other_learner_keeps_all(ada, ben, course):
    before, shared = rows_of(ben.pk), shared_counts()
    assert len(files_on_disk()) == 7

    response = signed_in(ada).post(URL, {"password": DEFAULT_PASSWORD})

    assert response.status_code == 204
    assert not User.objects.filter(pk=ada.pk).exists()
    assert set(rows_of(ada.pk).values()) == {0}
    assert rows_of(ben.pk) == before
    assert shared_counts() == shared
    assert sorted(files_on_disk().values()) == sorted(
        [b"pages of ben", b"picture of ben", b"voice of ben", b"shared sound"]
    )
    assert LeftoverFile.objects.count() == 0


def test_no_word_of_the_learner_stays_in_any_table(ada, ben):
    """Independent of data_map.py: read every column of every table of the database."""
    assert "ada" in str(LogEntry.objects.values_list("object_repr", flat=True))
    signed_in(ada).post(URL, {"password": DEFAULT_PASSWORD})
    found = []
    with connection.cursor() as cursor:
        for table in connection.introspection.table_names(cursor):
            cursor.execute(f"SELECT * FROM {connection.ops.quote_name(table)}")
            if re.search(r"\bada\b", str(cursor.fetchall())):
                found.append(table)
    assert found == []


def test_the_staffs_log_keeps_the_entry_without_the_words(ada, ben, staff):
    document = Document.objects.get(user=ada).pk
    signed_in(ada).post(URL, {"password": DEFAULT_PASSWORD})
    entries = LogEntry.objects.filter(user=staff, object_id__in=[str(ada.pk), str(document)])
    assert {(e.object_repr, e.change_message) for e in entries} == {("(deleted)", "")}
    assert LogEntry.objects.filter(user=staff, object_repr="ben").exists()


def test_the_staffs_log_forgets_a_row_that_was_deleted_before_the_account(ada, ben, staff):
    boss = Client()
    boss.force_login(UserFactory(is_staff=True, is_superuser=True))
    gone = Message.objects.filter(conversation__user=ada).first()
    boss.post(f"/admin/assistant/message/{gone.pk}/delete/", {"post": "yes"})
    assert LogEntry.objects.filter(object_repr__contains="hello from ada").exists()
    delete_account(ada.pk)
    assert not LogEntry.objects.filter(object_repr__contains="ada").exists()
    assert LogEntry.objects.filter(user=staff, object_repr="ben").exists()


def test_every_session_and_token_ends_at_once(ada, ben):
    here, elsewhere, other = signed_in(ada), signed_in(ada), signed_in(ben)
    browser = Client()
    browser.force_login(ada)
    bens = Client()
    bens.force_login(ben)

    here.post(URL, {"password": DEFAULT_PASSWORD})

    for client in (here, elsewhere):
        refused = client.get("/api/users/me/")
        # The app says "your account is deleted" on this code only (DeleteAccount.jsx).
        assert (refused.status_code, refused.json()["code"]) == (401, "user_not_found")
        late = client.post(URL, {"password": DEFAULT_PASSWORD})
        assert (late.status_code, late.json()["code"]) == (401, "user_not_found")
        again = APIClient().post("/api/users/token/refresh/", {"refresh": client.refresh_token})
        assert again.status_code == 401
    login = APIClient().post("/api/users/login/", {"username": "ada", "password": DEFAULT_PASSWORD})
    assert login.status_code == 401
    assert [s.get_decoded()["_auth_user_id"] for s in Session.objects.all()] == [str(ben.pk)]
    assert other.get("/api/users/me/").status_code == 200


def test_cached_values_of_the_learner_go(ada, ben):
    for user in (ada, ben):
        for key in context_cache_keys(user.pk):
            cache.set(key, "about them", 60)
    delete_account(ada.pk)
    assert [cache.get(key) for key in context_cache_keys(ada.pk)] == [None] * 3
    assert [cache.get(key) for key in context_cache_keys(ben.pk)] == ["about them"] * 3


def test_the_request_counts_and_the_days_ai_call_go(ada, ben):
    """Left by the app itself, so a changed key name does not go unnoticed."""
    today = timezone.now().date()
    days = [today - timedelta(days=1), today]
    for user in (ada, ben):
        client = signed_in(user)
        assert client.get("/api/users/me/export/").status_code == 200
        assert client.post(URL, {"password": "no"}).status_code == 400
        for day in days:
            assert take_learner_ai_call(user, day)
    scopes = ("account_export", "account_delete")
    assert all(cache.get(f"throttle_{scope}_{ada.pk}") for scope in scopes)

    assert signed_in(ada).post(URL, {"password": DEFAULT_PASSWORD}).status_code == 204

    assert [cache.get(f"throttle_{scope}_{ada.pk}") for scope in scopes] == [None, None]
    assert all(cache.get(f"throttle_{scope}_{ben.pk}") for scope in scopes)
    assert [learner_ai_used(ada, day) for day in days] == [False, False]
    assert [learner_ai_used(ben, day) for day in days] == [True, True]


def test_a_cache_that_is_down_does_not_stop_it(ada, monkeypatch):
    def down(*args, **kwargs):
        raise ConnectionError

    monkeypatch.setattr(account_deletion.cache, "delete_many", down)
    assert delete_account(ada.pk) is True
    assert not User.objects.filter(pk=ada.pk).exists()


def test_the_bot_finds_nobody_and_starts_anew(ada):
    from apps.bot.handlers.daily import _get_user_by_telegram_id
    from apps.bot.handlers.start import get_or_create_telegram_user

    delete_account(ada.pk)
    assert _get_user_by_telegram_id(4242) is None
    user, created = get_or_create_telegram_user(4242, "Someone")
    assert created and user.pk != ada.pk
    assert set(rows_of(user.pk).values()) == {0}


# Who may, and how it is confirmed


@pytest.mark.parametrize("body", [{}, {"password": ""}, {"password": "wrong"}, {"username": "ada"}])
def test_a_wrong_password_is_a_calm_no(ada, body):
    before = rows_of(ada.pk)
    response = signed_in(ada).post(URL, body, format="json")
    assert response.status_code == 400
    assert response.json() == {"code": "wrong_password"}
    assert rows_of(ada.pk) == before
    assert len(files_on_disk()) == 4


@pytest.mark.parametrize("password", [None, 5, ["x"], {"a": 1}])
def test_a_password_that_is_no_text_is_a_wrong_password(user, password):
    response = signed_in(user).post(URL, {"password": password}, format="json")
    assert response.status_code == 400


def test_an_account_without_a_password_confirms_with_its_user_name(user):
    user.set_unusable_password()
    user.save()
    client = signed_in(user)
    assert client.get("/api/users/me/").json()["has_password"] is False
    for body in ({}, {"password": "x"}, {"username": user.username.upper()}):
        response = client.post(URL, body, format="json")
        assert (response.status_code, response.json()) == (400, {"code": "wrong_username"})
    assert client.post(URL, {"username": user.username}).status_code == 204


def test_an_account_with_a_password_says_so(user):
    assert signed_in(user).get("/api/users/me/").json()["has_password"] is True


@pytest.mark.parametrize("role", ["is_staff", "is_superuser"])
def test_staff_cannot_delete_themselves(role):
    boss = UserFactory(**{role: True})
    response = signed_in(boss).post(URL, {"password": DEFAULT_PASSWORD})
    assert (response.status_code, response.json()) == (403, {"code": "staff_account"})
    with pytest.raises(StaffAccount):
        delete_account(boss.pk)
    assert User.objects.filter(pk=boss.pk).exists()


def test_it_needs_a_session_and_a_post(user):
    assert APIClient().post(URL, {"password": DEFAULT_PASSWORD}).status_code == 401
    assert signed_in(user).delete(URL).status_code == 405
    assert User.objects.filter(pk=user.pk).exists()


def test_tries_are_limited(user):
    client = signed_in(user)
    codes = [client.post(URL, {"password": "no"}).status_code for _ in range(10)]
    assert codes == [400] * 10
    refused = client.post(URL, {"password": DEFAULT_PASSWORD})
    assert refused.status_code == 429
    assert int(refused["Retry-After"]) > 0


def test_a_second_deletion_finds_nothing(ada):
    assert delete_account(ada.pk) is True
    assert delete_account(ada.pk) is False


# Files


def test_files_stay_when_the_database_says_no(ada, monkeypatch):
    def refuse(self, *args, **kwargs):
        raise IntegrityError

    before = rows_of(ada.pk)
    monkeypatch.setattr(User, "delete", refuse)
    with pytest.raises(IntegrityError):
        delete_account(ada.pk)
    assert rows_of(ada.pk) == before
    assert len(files_on_disk()) == 4
    assert LeftoverFile.objects.count() == 0


@pytest.mark.parametrize("error", [IntegrityError, OperationalError])
def test_a_row_written_at_the_same_moment_only_costs_another_try(ada, monkeypatch, error):
    real, calls = User.delete, []

    def once(self, *args, **kwargs):
        calls.append(1)
        if len(calls) == 1:
            raise error
        return real(self, *args, **kwargs)

    monkeypatch.setattr(User, "delete", once)
    assert delete_account(ada.pk) is True
    assert len(calls) == 2
    assert set(rows_of(ada.pk).values()) == {0}


def test_a_file_that_cannot_be_deleted_is_listed_retried_and_reported(ada, monkeypatch, caplog):
    name = Document.objects.get(user=ada).file.name

    def stubborn(self, path):
        if path == name:
            raise PermissionError(f"no: {path}")
        return real(self, path)

    default_storage.exists(name)  # sets the lazy storage up
    storage = type(default_storage._wrapped)
    real = storage.delete
    monkeypatch.setattr(storage, "delete", stubborn)

    assert signed_in(ada).post(URL, {"password": DEFAULT_PASSWORD}).status_code == 204
    row = LeftoverFile.objects.get()
    assert (row.name, row.tries, row.last_error) == (name, 1, "PermissionError")
    assert "1 leftover files" in caplog.text
    assert name not in caplog.text

    out = StringIO()
    call_command("leftover_files", stdout=out)
    assert name in out.getvalue() and "PermissionError" in out.getvalue()
    assert remove_leftover_files() == {"gone": 0, "failed": 1}

    monkeypatch.setattr(storage, "delete", real)
    out = StringIO()
    call_command("leftover_files", "--remove", stdout=out)
    assert "deleted: 1, not deleted: 0" in out.getvalue()
    assert not default_storage.exists(name)
    assert LeftoverFile.objects.count() == 0


def test_a_request_leaves_the_rest_of_many_files_to_the_task(ada, monkeypatch):
    monkeypatch.setattr(leftover_files, "REQUEST_SECONDS", 0)
    delete_account(ada.pk)
    assert LeftoverFile.objects.count() == 3
    assert remove_leftover_files() == {"gone": 3, "failed": 0}
    assert list(files_on_disk().values()) == [b"shared sound"]


def test_a_file_another_row_points_at_stays(ada, ben):
    shared = Document.objects.get(user=ada).file.name
    Document.objects.filter(user=ben).update(file=shared)
    delete_account(ada.pk)
    assert default_storage.exists(shared)
    assert LeftoverFile.objects.count() == 0


def test_the_operator_finds_files_no_row_points_at(ada):
    old = default_storage.save("pronunciation/old.webm", ContentFile(b"old"))
    new = default_storage.save("pronunciation/new.webm", ContentFile(b"on its way"))
    long_ago = time.time() - 2 * 24 * 60 * 60
    for name in (old, Document.objects.get(user=ada).file.name):
        os.utime(default_storage.path(name), (long_ago, long_ago))

    out = StringIO()
    call_command("leftover_files", "--orphans", stdout=out)
    assert "without a row: 1" in out.getvalue() and old in out.getvalue()
    assert default_storage.exists(old)

    call_command("leftover_files", "--orphans", "--remove", stdout=StringIO())
    assert not default_storage.exists(old)
    assert default_storage.exists(new)
    assert len(files_on_disk()) == 5


def test_two_removers_never_take_a_new_file_for_the_old_one(ada, ben, monkeypatch):
    """The second one read the list before the first was done and the name was used again."""
    monkeypatch.setattr(leftover_files, "REQUEST_SECONDS", 0)
    name = Document.objects.get(user=ada).file.name
    delete_account(ada.pk)
    pk = LeftoverFile.objects.get(name=name).pk
    assert leftover_files._remove_one(pk) is True
    assert default_storage.save(name, ContentFile(b"new")) == name  # its row is not there yet
    assert leftover_files._remove_one(pk) is None
    assert default_storage.exists(name)


def test_an_upload_gets_a_name_of_its_own(ben):
    rows = [
        create_with_file(
            Document, user=ben, title="t", file=ContentFile(b"x", name="cv.pdf"), file_type="pdf"
        )
        for _ in range(2)
    ]
    assert len({row.file.name for row in rows}) == 2
    from apps.users.data_export import _path_in_zip

    for row in rows:
        assert row.file.name.endswith("-cv.pdf") and len(row.file.name) > 40
        assert _path_in_zip("documents", 5, row.file.name) == "files/documents/5-cv.pdf"


def test_deleting_a_document_takes_its_file_with_it(ada):
    document = Document.objects.get(user=ada)
    response = signed_in(ada).delete(f"/api/documents/{document.pk}/")
    assert response.status_code == 204
    assert not default_storage.exists(document.file.name)


# Work in progress


def test_a_request_that_saves_the_learner_late_does_not_bring_them_back(ada):
    late = User.objects.get(pk=ada.pk)
    delete_account(ada.pk)
    late.city = "Lyon"
    with pytest.raises(User.NotUpdated):
        late.save()
    with pytest.raises(User.NotUpdated):
        late.save(update_fields=["city"])
    assert not User.objects.filter(pk=ada.pk).exists()


@pytest.mark.parametrize(
    ("method", "url", "body"),
    [
        ("patch", "/api/users/me/", {"daily_goal_minutes": 20}),
        (
            "put",
            "/api/users/change-password/",
            {"old_password": DEFAULT_PASSWORD, "new_password": "another-pass-1"},
        ),
    ],
)
def test_a_late_save_through_the_api_is_told_the_session_is_over(ada, method, url, body):
    client = APIClient()
    client.force_authenticate(User.objects.get(pk=ada.pk))
    delete_account(ada.pk)
    assert getattr(client, method)(url, body, format="json").status_code == 401
    assert not User.objects.filter(pk=ada.pk).exists()


def test_a_late_upload_leaves_no_file(ada):
    late = User.objects.get(pk=ada.pk)
    delete_account(ada.pk)
    before = files_on_disk()
    with pytest.raises(IntegrityError):
        create_with_file(
            Document, user=late, title="t", file=ContentFile(b"late", name="l.txt"), file_type="txt"
        )
    assert files_on_disk() == before
    assert Document.objects.count() == 0


def test_queued_tasks_find_nothing_and_stop(ada):
    document = Document.objects.get(user=ada).pk
    response = ExamResponse.objects.get(session__user=ada).pk
    session = ExamSession.objects.get(user=ada).pk
    message = Message.objects.filter(conversation__user=ada).first()
    delete_account(ada.pk)

    from apps.assistant.tasks import check_chat_message, summarize_conversation
    from apps.core.practice.tasks import mark_practice_answer
    from apps.core.tasks import run_followup_task

    assert process_document_task.apply(args=[document]).successful()
    assert grade_response.apply(args=[response]).successful()
    assert check_chat_message.apply(args=[message.pk]).get() == {"status": "missing"}
    assert summarize_conversation.apply(args=[message.conversation_id]).successful()
    assert mark_practice_answer.apply(args=[1]).get() == {"status": "missing"}
    assert run_followup_task.apply(args=[1]).successful()
    assert finalize_writing(session) is False
    assert set(rows_of(ada.pk).values()) == {0}


@pytest.mark.parametrize("fails", [False, True])
def test_a_document_being_read_does_not_come_back(ada, monkeypatch, fails):
    document = Document.objects.get(user=ada)

    def embed(self, texts):
        delete_account(ada.pk)
        if fails:
            raise RuntimeError("the service is down")
        return [[0.1] for _ in texts]

    monkeypatch.setattr("services.rag.pipeline.GeminiEmbedder.__init__", lambda self, **kw: None)
    monkeypatch.setattr("services.rag.pipeline.GeminiEmbedder.embed_batch", embed)
    assert process_document_task.apply(args=[document.pk]).successful()
    assert Document.objects.count() == DocumentChunk.objects.count() == 0


def test_the_marking_is_not_kept_in_the_result_store():
    assert grade_response.ignore_result is True


def test_an_exam_text_being_marked_does_not_come_back(ada, monkeypatch):
    from types import SimpleNamespace

    ExamResponse.objects.filter(session__user=ada).update(
        grading_status="pending", grading_task_id="t1"
    )
    ExamSession.objects.filter(user=ada).update(completed_at=timezone.now())

    def generate(**kwargs):
        delete_account(ada.pk)
        return SimpleNamespace(content='{"score": 10, "max_score": 20}')

    monkeypatch.setattr(
        "apps.exam_prep.tasks.create_llm_router",
        lambda *a, **kw: SimpleNamespace(generate=generate),
    )
    response = ExamResponse.objects.get(session__user=ada).pk
    assert grade_response.apply(args=[response], task_id="t1").successful()
    assert set(rows_of(ada.pk).values()) == {0}


def test_one_exam_that_cannot_be_closed_does_not_stop_the_others(ada, ben, monkeypatch):
    from apps.exam_prep import tasks

    ExamSession.objects.update(section="CE", deadline_at=timezone.now() - timedelta(days=1))
    real, gone = tasks.close_if_expired, ExamSession.objects.get(user=ada).pk

    def close(session, now, **options):
        if session.pk == gone:
            raise OperationalError("deadlock detected")
        return real(session, now, **options)

    monkeypatch.setattr(tasks, "close_if_expired", close)
    assert close_expired_exam_sessions() == 1
    assert ExamSession.objects.get(user=ben).completed_at is not None


@pytest.mark.skipif(connection.vendor != "postgresql", reason="needs real row locks")
def test_a_message_sent_while_the_account_goes_is_refused(ada):
    """Two real connections: the row waits for the deletion and then has no learner."""
    chat = Conversation.objects.get(user=ada)
    deleting, sent = threading.Event(), []
    real = User.delete

    def slow(self, *args, **kwargs):
        deleting.set()
        sender.join(timeout=0.5)  # still waiting for our lock
        assert sender.is_alive()
        return real(self, *args, **kwargs)

    def send():
        deleting.wait(5)
        try:
            Conversation.objects.create(user_id=ada.pk, title="late")
            sent.append("saved")
        except IntegrityError:
            sent.append("refused")
        finally:
            connection.close()

    sender = threading.Thread(target=send)
    sender.start()
    User.delete = slow
    try:
        assert delete_account(ada.pk) is True
    finally:
        User.delete = real
        sender.join(5)
    assert sent == ["refused"]
    assert not Conversation.objects.filter(pk=chat.pk).exists()
    assert set(rows_of(ada.pk).values()) == {0}


# The admin, and the log


def test_the_admin_deletes_the_same_way(ada, ben):
    boss = UserFactory(username="boss", is_staff=True, is_superuser=True)
    client = Client()
    client.force_login(boss)
    page = f"/admin/users/user/{ada.pk}/delete/"
    assert client.post(page, {"post": "yes"}).status_code == 302
    assert set(rows_of(ada.pk).values()) == {0}
    assert len(files_on_disk()) == 4
    client.post(
        "/admin/users/user/",
        {"action": "delete_selected", "_selected_action": [ben.pk], "post": "yes"},
    )
    assert not User.objects.filter(pk=ben.pk).exists()
    assert list(files_on_disk().values()) == [b"shared sound"]
    assert AudioClip.objects.count() == 1


@pytest.mark.skipif(connection.vendor != "postgresql", reason="needs deferred constraints")
def test_the_admin_tries_again_too_when_a_row_slips_in(ada, monkeypatch):
    chat = Conversation.objects.get(user=ada)
    boss = Client()
    boss.force_login(UserFactory(is_staff=True, is_superuser=True))
    real, calls = User.delete, []

    def slip(self, *args, **kwargs):
        result = real(self, *args, **kwargs)
        calls.append(1)
        if len(calls) == 1:  # a row whose learner is gone, as a concurrent request leaves it
            Message.objects.create(conversation_id=chat.pk, role="user", content="late")
        return result

    monkeypatch.setattr(User, "delete", slip)
    page = f"/admin/users/user/{ada.pk}/delete/"
    assert boss.post(page, {"post": "yes"}).status_code == 302
    assert len(calls) == 2
    assert set(rows_of(ada.pk).values()) == {0}


def test_nothing_personal_is_logged(ada, caplog):
    caplog.set_level(logging.DEBUG)
    number = ada.pk
    signed_in(ada).post(URL, {"password": "not-my-password"})
    signed_in(ada).post(URL, {"password": DEFAULT_PASSWORD})
    ours = [r.getMessage() for r in caplog.records if r.name.startswith(("apps", "services"))]
    assert f"Account {number} deleted" in ours
    for word in ("ada", DEFAULT_PASSWORD, "not-my-password", "4242"):
        assert word not in " ".join(ours)
