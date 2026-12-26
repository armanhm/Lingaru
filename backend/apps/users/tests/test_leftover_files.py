"""A row that goes takes its file with it, and never a file another row uses."""

import os
import time
import unicodedata
from io import BytesIO, StringIO
from types import SimpleNamespace

import pytest
from django.apps import apps
from django.contrib import admin
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.core.management import CommandError, call_command
from django.db import IntegrityError, OperationalError, connection, transaction
from django.test import Client
from PIL import Image
from rest_framework.test import APIClient

from apps.assistant.engine import Picture, Turn, prepare, send
from apps.assistant.models import Conversation, ImageQuery
from apps.bot.handlers.chat import _store
from apps.core.retention import delete_files
from apps.documents.models import Document
from apps.media.models import AudioClip, PronunciationAttempt
from apps.users import leftover_files
from apps.users.admin_files import DeletesFiles
from apps.users.data_map import FILE_TABLES, SHARED_FILES
from apps.users.models import LeftoverFile
from tests.factories import UserFactory

# Real commits: the files go after one.
pytestmark = pytest.mark.django_db(transaction=True)

DOCUMENT = ("documents.Document", "file")
PICTURE = ("assistant.ImageQuery", "image_file")


@pytest.fixture(autouse=True)
def _media(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path


@pytest.fixture
def boss():
    client = Client()
    client.force_login(UserFactory(is_staff=True, is_superuser=True))
    return client


def add(user, kind, name="a.txt"):
    label, field = kind
    return apps.get_model(label).objects.create(
        user=user, **{field: ContentFile(b"words of a learner", name=name)}
    )


def name_of(row, kind):
    return getattr(row, kind[1]).name


def delete_one(boss, row):
    page = f"/admin/{row._meta.app_label}/{row._meta.model_name}"
    return boss.post(f"{page}/{row.pk}/delete/", {"post": "yes"})


def delete_some(boss, rows):
    page = f"/admin/{rows[0]._meta.app_label}/{rows[0]._meta.model_name}/"
    chosen = {"_selected_action": [row.pk for row in rows]}
    return boss.post(page, {"action": "delete_selected", "post": "yes", **chosen})


@pytest.fixture
def stubborn(monkeypatch):
    """A storage that deletes nothing."""

    def refuse(self, name):
        raise PermissionError(name)

    default_storage.exists("x")  # sets the lazy storage up
    monkeypatch.setattr(type(default_storage._wrapped), "delete", refuse)


# The admin


def test_every_admin_page_of_a_table_with_files_takes_them_along():
    for table in FILE_TABLES:
        page = admin.site._registry.get(apps.get_model(table.model))
        assert page is None or isinstance(page, DeletesFiles), table.model


@pytest.mark.parametrize("kind", [DOCUMENT, PICTURE])
def test_deleting_one_in_the_admin_deletes_its_file_only(user, boss, kind):
    gone, kept = add(user, kind), add(user, kind)
    assert delete_one(boss, gone).status_code == 302
    assert list(type(gone).objects.all()) == [kept]
    assert not default_storage.exists(name_of(gone, kind))
    assert default_storage.exists(name_of(kept, kind))
    assert LeftoverFile.objects.count() == 0


@pytest.mark.parametrize("kind", [DOCUMENT, PICTURE])
def test_deleting_some_in_the_admin_deletes_their_files_only(user, boss, kind):
    *gone, kept = [add(user, kind) for _ in range(3)]
    assert delete_some(boss, gone).status_code == 302
    assert list(type(kept).objects.all()) == [kept]
    assert [default_storage.exists(name_of(row, kind)) for row in gone] == [False, False]
    assert default_storage.exists(name_of(kept, kind))


@pytest.mark.parametrize("delete", [delete_one, lambda boss, row: delete_some(boss, [row])])
@pytest.mark.parametrize("kind", [DOCUMENT, PICTURE])
def test_the_admin_leaves_a_file_another_row_uses(user, boss, kind, delete):
    gone, other = add(user, kind), add(user, kind)
    shared = name_of(gone, kind)
    type(other).objects.filter(pk=other.pk).update(**{kind[1]: shared})
    delete(boss, gone)
    assert not type(gone).objects.filter(pk=gone.pk).exists()
    assert default_storage.exists(shared)


@pytest.mark.parametrize("delete", [delete_one, lambda boss, row: delete_some(boss, [row])])
@pytest.mark.parametrize("kind", [DOCUMENT, PICTURE])
def test_a_file_the_admin_cannot_delete_is_listed(user, boss, kind, delete, stubborn):
    gone = add(user, kind)
    assert delete(boss, gone).status_code == 302
    assert LeftoverFile.objects.get().name == name_of(gone, kind)


@pytest.mark.parametrize("delete", [delete_one, lambda boss, row: delete_some(boss, [row])])
@pytest.mark.parametrize("kind", [DOCUMENT, PICTURE])
def test_the_file_stays_when_the_admins_deletion_is_refused(user, boss, kind, delete, monkeypatch):
    row = add(user, kind)

    def refuse(*args, **kwargs):
        assert default_storage.exists(name_of(row, kind))  # not touched before the commit
        raise IntegrityError

    monkeypatch.setattr("django.db.models.query.QuerySet.delete", refuse)
    with pytest.raises(IntegrityError):
        delete(boss, row)
    assert type(row).objects.filter(pk=row.pk).exists()
    assert default_storage.exists(name_of(row, kind))
    assert LeftoverFile.objects.count() == 0


@pytest.mark.parametrize("kind", [DOCUMENT, PICTURE])
def test_the_file_stays_when_the_commit_never_comes(user, kind):
    row = add(user, kind)
    with pytest.raises(IntegrityError), transaction.atomic():
        leftover_files.delete_with_files(type(row).objects.all())
        assert not type(row).objects.exists()
        raise IntegrityError
    assert type(row).objects.get() == row
    assert default_storage.exists(name_of(row, kind))


# Files that are not ours to delete


@pytest.mark.parametrize("path", sorted(SHARED_FILES))
def test_a_file_of_everyone_is_never_deleted(path):
    label, field = path.rsplit(".", 1)
    model = apps.get_model(label)
    name = default_storage.save(f"{model._meta.get_field(field).upload_to}x.bin", ContentFile(b"x"))
    if model is AudioClip:
        AudioClip.objects.create(text_content="le chat", language="fr", audio_file=name)
    else:
        from apps.grammar.models import GrammarCategory, GrammarTopic

        category = GrammarCategory.objects.create(name="Verbes", slug="verbes", order=1)
        topic = GrammarTopic.objects.create(category=category, title="t", slug="t", cefr_level="A2")
        size = {"seconds": 60, "width": 16, "height": 9}
        model.objects.create(topic=topic, **size, **{field: name})
    leftover_files.plan([name])
    assert leftover_files.remove() == (1, 0)
    assert default_storage.exists(name)
    assert LeftoverFile.objects.count() == 0


# Files without a row


def old_file(name):
    name = default_storage.save(name, ContentFile(b"old"))
    long_ago = time.time() - 2 * 24 * 60 * 60
    os.utime(default_storage.path(name), (long_ago, long_ago))
    return name


def orphans(*options):
    out = StringIO()
    call_command("leftover_files", "--orphans", *options, stdout=out)
    return out.getvalue()


FOLDERS = ["documents", "image_queries", "pronunciation"]


@pytest.mark.parametrize("folder", FOLDERS)
def test_an_empty_database_deletes_no_files(folder):
    name = old_file(f"{folder}/a.txt")
    with pytest.raises(CommandError, match=f"(?s){folder}.*--trust-database"):
        orphans("--remove")
    assert default_storage.exists(name)
    assert LeftoverFile.objects.count() == 0  # nor does the hourly task get to them


def test_a_database_with_other_rows_deletes_no_files_either(user):
    """The wrong database can have rows too, but none of them knows these files."""
    name = old_file("documents/a.txt")
    Document.objects.create(user=user, title="t", file="documents/elsewhere.txt", file_type="txt")
    with pytest.raises(CommandError):
        orphans("--remove")
    assert default_storage.exists(name)


def test_one_doubtful_folder_stops_the_others_too(user):
    add(user, DOCUMENT)
    names = [old_file("documents/a.txt"), old_file("image_queries/b.png")]
    with pytest.raises(CommandError, match="image_queries"):
        orphans("--remove")
    assert all(default_storage.exists(name) for name in names)


def test_the_list_of_a_doubtful_folder_says_so():
    old_file("documents/a.txt")
    shown = orphans()
    assert "documents/a.txt" in shown
    assert "--trust-database" in shown


def test_the_operator_can_say_that_the_database_is_right():
    name = old_file("documents/a.txt")
    assert "deleted: 1" in orphans("--remove", "--trust-database")
    assert not default_storage.exists(name)


def test_files_beside_known_ones_need_no_extra_word(user):
    known = add(user, DOCUMENT)
    name = old_file("documents/a.txt")
    assert "deleted: 1" in orphans("--remove")
    assert not default_storage.exists(name)
    assert default_storage.exists(known.file.name)


@pytest.mark.parametrize("on_disk, in_row", [("NFD", "NFC"), ("NFC", "NFD")])
def test_a_file_whose_accents_are_written_the_other_way_is_kept(user, on_disk, in_row):
    """A copied folder can hold the same name with its accents taken apart."""
    add(user, DOCUMENT)
    name = old_file(unicodedata.normalize(on_disk, "documents/\u00e9t\u00e9.txt"))
    row = unicodedata.normalize(in_row, name)
    assert row != name
    Document.objects.create(user=user, title="t", file=row, file_type="txt")
    assert "without a row: 0" in orphans("--remove")
    leftover_files.plan([name])  # nor when it was already listed
    leftover_files.remove()
    assert default_storage.exists(name)


# The other ways in and out


def test_a_recording_the_nightly_prune_cannot_delete_is_tried_again(stubborn):
    assert delete_files(["pronunciation/a.webm"]) == 1
    assert LeftoverFile.objects.get().name == "pronunciation/a.webm"


def picture():
    data = BytesIO()
    Image.new("RGB", (4, 4)).save(data, format="PNG")
    return data.getvalue()


def send_on_the_web(user):
    client = APIClient()
    client.force_authenticate(user)
    return client.post("/api/assistant/image-query/", {"image": ContentFile(picture(), "menu.png")})


def send_in_the_bot(user):
    chat = Conversation.objects.create(user_id=user.pk)
    photo = Picture(picture(), "image/jpeg")
    turn = Turn(user, chat, said="[Image uploaded]", asked="", picture=photo, cards=False)
    prepared = prepare(turn)
    return _store(prepared, send(prepared))


@pytest.fixture
def vision(monkeypatch):
    answer = SimpleNamespace(content="a menu", provider="none", tokens_used=1)
    router = SimpleNamespace(generate_with_image=lambda **kwargs: answer)
    monkeypatch.setattr("apps.assistant.engine.create_llm_router", lambda *a, **kw: router)
    return router


@pytest.mark.parametrize("send", [send_on_the_web, send_in_the_bot])
def test_a_picture_gets_a_name_of_its_own(user, vision, send):
    send(user)
    first = ImageQuery.objects.get()
    name = first.image_file.name
    default_storage.delete(name)
    first.delete()
    send(user)
    assert ImageQuery.objects.get().image_file.name != name


@pytest.mark.parametrize("send", [send_on_the_web, send_in_the_bot])
def test_a_picture_whose_row_is_refused_leaves_no_file(user, vision, monkeypatch, send):
    def refuse(self, *args, **kwargs):
        self.image_file.save(self.image_file.name, self.image_file.file, save=False)
        raise IntegrityError

    monkeypatch.setattr(ImageQuery, "save", refuse)
    with pytest.raises(IntegrityError):
        send(user)
    assert default_storage.listdir("image_queries")[1] == []


def test_a_picture_whose_turn_is_not_stored_leaves_no_file(user, vision, monkeypatch):
    """Its row was saved, and went again with the rest of the turn."""

    def fail(*args, **kwargs):
        assert ImageQuery.objects.exists()
        assert default_storage.listdir("image_queries")[1]
        raise IntegrityError

    monkeypatch.setattr("apps.assistant.views.remember_turn", fail)
    with pytest.raises(IntegrityError):
        send_on_the_web(user)
    assert not ImageQuery.objects.exists()
    assert default_storage.listdir("image_queries")[1] == []


@pytest.mark.parametrize("send", [send_on_the_web, send_in_the_bot])
def test_a_picture_whose_commit_fails_leaves_no_file(user, vision, monkeypatch, send):
    def fail():
        raise OperationalError("database is locked")

    with monkeypatch.context() as broken, pytest.raises(OperationalError):
        broken.setattr(connection, "commit", fail)
        send(user)
    assert not ImageQuery.objects.exists()
    assert default_storage.listdir("image_queries")[1] == []


def test_a_stored_picture_keeps_its_file_whatever_fails_later(user, vision, monkeypatch):
    def fail(*args):
        raise RuntimeError

    monkeypatch.setattr("apps.assistant.engine._reward_conversation", fail)
    with pytest.raises(RuntimeError):
        send_on_the_web(user)
    assert default_storage.exists(ImageQuery.objects.get().image_file.name)


def test_a_picture_that_cannot_be_looked_up_keeps_its_file(user, vision, monkeypatch):
    """The error is the one that happened, and the file is kept: its row may be there."""

    def fail(*args, **kwargs):
        monkeypatch.setattr(ImageQuery.objects, "filter", locked)
        raise IntegrityError

    def locked(*args, **kwargs):
        raise OperationalError("database is locked")

    monkeypatch.setattr("apps.assistant.views.remember_turn", fail)
    with pytest.raises(IntegrityError):
        send_on_the_web(user)
    assert len(default_storage.listdir("image_queries")[1]) == 1


def test_a_recording_in_use_is_no_orphan(user):
    in_use = old_file("pronunciation/used.webm")
    PronunciationAttempt.objects.create(user=user, expected_text="le chat", audio_file=in_use)
    old = old_file("pronunciation/old.webm")
    orphans("--remove")
    assert default_storage.exists(in_use)
    assert not default_storage.exists(old)
