"""The export gives a learner everything of their own, nothing secret and nothing of others."""

import io
import json
import logging
import tracemalloc
import zipfile

import pytest
from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.utils import timezone
from rest_framework.test import APIClient

from apps.documents.models import Document
from apps.exam_prep.models import ExamResponse
from apps.my_notes.models import MyNote
from apps.users.data_export import export_zip
from apps.users.data_map import AREAS, TABLES
from config import heartbeat

from .full_learner import Course, full_learner

URL = "/api/users/me/export/"
User = get_user_model()

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _media(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path


@pytest.fixture
def course():
    return Course()


@pytest.fixture
def ada(course):
    return full_learner(course, "ada")


@pytest.fixture
def ben(course):
    return full_learner(course, "ben")


def ask(user, **params):
    client = APIClient()
    client.force_authenticate(user)
    return client.get(URL, params)


def unzip(response) -> dict[str, bytes]:
    archive = zipfile.ZipFile(io.BytesIO(b"".join(response.streaming_content)))
    assert archive.testzip() is None
    return {name.removeprefix("lingaru/"): archive.read(name) for name in archive.namelist()}


def test_every_given_table_is_in_the_zip_with_all_its_rows(ada, ben):
    files = unzip(ask(ada))
    for table in TABLES:
        if table.area:
            rows = json.loads(files[f"{table.area}.json"])[table.name]
            assert len(rows) == table.rows(ada.pk).count() > 0, table.model


def test_nothing_of_another_learner_is_in_it(ada, ben):
    files = unzip(ask(ada))
    for name, content in files.items():
        assert "ben" not in name
        assert b"ben" not in content, name
        if name != "README.txt" and name.endswith(".json"):
            json.loads(content)
    assert b"hello from ada" in files["chats.json"]


def test_nothing_secret_is_in_it(ada):
    everything = b"".join(unzip(ask(ada)).values())
    for secret in (ada.password, "task-id-of-ada", "raw reply about ada", "is_staff"):
        assert secret.encode() not in everything
    assert str(default_storage.base_location).encode() not in everything


def test_the_files_are_in_it_and_the_rows_name_them(ada):
    files = unzip(ask(ada))
    document = json.loads(files["documents.json"])["documents"][0]
    assert files[document["file"]] == b"pages of ada"
    picture = json.loads(files["chats.json"])["pictures"][0]
    assert files[picture["file"]] == b"picture of ada"
    new, old = json.loads(files["practice.json"])["pronunciation"]
    assert files[new["file"]] == b"voice of ada"
    assert old["file"] is None
    assert b"shared sound" not in b"".join(files.values())


def test_the_rows_are_readable(ada):
    files = unzip(ask(ada))
    assert json.loads(files["profile.json"])["email"] == "ada@example.com"
    cards = json.loads(files["words.json"])["cards"]
    assert {c["french"] for c in cards} == {"la cuisine", None}
    assert len(json.loads(files["words.json"])["answers"]) == 2  # the one taken back too
    answer = json.loads(files["practice.json"])["answers"][0]
    assert answer["points"] == ["la cuisine"] == [answer["tested"]]
    assert json.loads(files["exams.json"])["answers"][0]["marking"]["score"] == 12
    assert "été" in files["notes.json"].decode()


def test_a_failed_marking_does_not_show_the_technical_error(ada):
    ExamResponse.objects.update(ai_feedback='{"error": "grading_failed", "detail": "at 10.0.0.1"}')
    files = unzip(ask(ada))
    assert json.loads(files["exams.json"])["answers"][0]["marking"] == {"error": "marking_failed"}
    assert b"10.0.0.1" not in files["exams.json"]


def test_a_missing_file_is_named_in_the_readme_and_breaks_nothing(ada):
    document = Document.objects.get(user=ada)
    default_storage.delete(document.file.name)
    files = unzip(ask(ada))
    path = json.loads(files["documents.json"])["documents"][0]["file"]
    assert path not in files
    assert path in files["README.txt"].decode()
    assert any(name.startswith("files/pictures/") for name in files)


def test_an_export_that_breaks_off_is_no_whole_zip_and_is_reported(ada, caplog, monkeypatch):
    """The page looks for the end of the ZIP before it saves it (wholeZip.js)."""

    def broken(*args):
        raise RuntimeError("words of ada")

    monkeypatch.setattr("apps.users.data_export._learner_files", broken)
    sent = b""
    with pytest.raises(RuntimeError):
        for piece in ask(ada).streaming_content:
            sent += piece
    assert sent
    assert not zipfile.is_zipfile(io.BytesIO(sent))
    ours = [r.getMessage() for r in caplog.records if r.name == "apps.users.data_export"]
    assert ours == [f"Export of account {ada.pk} broke off: RuntimeError"]


def test_the_readme_says_that_read_aloud_text_stays(course):
    for language, words in (("en", "the text that was read"), ("fr", "le texte qui a été lu")):
        learner = full_learner(course, f"reader-{language}", ui_language=language)
        assert words in unzip(ask(learner))["README.txt"].decode()


def test_the_readme_is_in_the_learners_language(course):
    french = full_learner(course, "zoe", ui_language="fr")
    unset = full_learner(course, "max")
    assert "Tes données Lingaru" in unzip(ask(french, lang="en"))["README.txt"].decode()
    assert "Tes données Lingaru" in unzip(ask(unset, lang="fr"))["README.txt"].decode()
    readme = unzip(ask(unset, lang="xx"))["README.txt"].decode()
    assert "Your Lingaru data" in readme
    assert all(f"{area}.json" in readme for area in AREAS)


def test_a_new_account_gets_a_whole_zip(user):
    files = unzip(ask(user))
    assert json.loads(files["words.json"]) == {"cards": [], "answers": []}


def test_it_is_a_private_download_that_needs_a_session(ada):
    response = ask(ada)
    assert response["Content-Type"] == "application/zip"
    assert response["Content-Disposition"].startswith('attachment; filename="lingaru-')
    assert response["Cache-Control"] == "no-store, private"
    assert APIClient().get(URL).status_code == 401


def test_it_is_throttled(user, course):
    assert [ask(user).status_code for _ in range(6)] == [200] * 5 + [429]
    assert ask(full_learner(course, "ben")).status_code == 200


def test_names_in_the_zip_are_safe_to_unpack(ada):
    Document.objects.filter(user=ada).update(file="documents/..\\..\\evil<1>.txt")
    row = json.loads(unzip(ask(ada))["documents.json"])["documents"][0]
    assert row["file"] == f"files/documents/{row['id']}-evil_1_.txt"


def test_a_big_account_is_streamed_in_small_pieces_with_a_sign_of_life(user):
    size = 12 * 1024 * 1024
    name = default_storage.save("documents/big.txt", ContentFile(b""))
    with open(default_storage.path(name), "wb") as file:
        file.truncate(size)
    Document.objects.create(user=user, title="big", file=name, file_type="txt")
    text = "é" * 5000
    MyNote.objects.bulk_create(
        MyNote(user=user, title="n", body_markdown=text) for _ in range(1500)
    )
    beats = []
    heartbeat.use(lambda: beats.append(1))
    tracemalloc.start()
    try:
        total = longest = pieces = 0
        for piece in export_zip(user, "en", timezone.now()):
            total, longest, pieces = total + len(piece), max(longest, len(piece)), pieces + 1
        peak = tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()
        heartbeat.use(None)
    assert total > size
    assert longest < 1024 * 1024
    assert len(beats) == pieces > 100
    assert peak < 12 * 1024 * 1024  # 27 MB of content went through


def test_no_learner_text_is_logged(ada, caplog):
    caplog.set_level(logging.DEBUG, logger="apps")
    default_storage.delete(Document.objects.get(user=ada).file.name)
    unzip(ask(ada))
    assert "finished" in caplog.text
    assert "ada" not in caplog.text
