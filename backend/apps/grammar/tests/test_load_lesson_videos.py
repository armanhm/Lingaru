"""load_lesson_videos puts finished lesson videos on their grammar topics."""

import json
import re
from io import StringIO
from pathlib import Path

import pytest
from django.core.files.storage import default_storage
from django.core.management import CommandError, call_command
from django.db import DatabaseError

from apps.grammar import lesson_videos
from apps.grammar.models import GrammarCategory, GrammarTopic, TopicVideo

from .video_files import jpeg, mp4

SCRIPT = {
    "slug": "essai",
    "title": "Essai",
    "lesson": "le-contraste",
    "scenes": [
        {"type": "hook", "lines": ["Il lisait ou il a lu ?", "Voici."]},
        {"type": "example", "lines": ["Il pleuvait.", "Je lisais."]},
        {"type": "question", "lines": ["À toi."], "answerLines": ["Je dormais."]},
    ],
}
TRANSCRIPT = [
    "Il lisait ou il a lu ?",
    "Voici.",
    "Il pleuvait. Je lisais.",
    "À toi.",
    "Je dormais.",
]


@pytest.fixture(autouse=True)
def place(tmp_path, settings, monkeypatch):
    """A video folder with one script, a media folder and a folder of finished videos."""
    settings.MEDIA_ROOT = tmp_path / "media"
    monkeypatch.setattr(lesson_videos, "VIDEO_DIR", tmp_path / "video")
    (tmp_path / "video" / "scripts").mkdir(parents=True)
    write_script(tmp_path, SCRIPT)
    return tmp_path


@pytest.fixture(autouse=True)
def topics(db):
    category = GrammarCategory.objects.create(name="Les temps", slug="temps")
    return {
        slug: GrammarTopic.objects.create(
            category=category, title=slug.title(), slug=slug, explanation="x"
        )
        for slug in ("le-contraste", "autre")
    }


@pytest.fixture
def committed(django_capture_on_commit_callbacks):
    """Runs the command as it runs outside a test: what waits for the commit is done."""

    def run(*args, **options):
        with django_capture_on_commit_callbacks(execute=True):
            return load(*args, **options)

    return run


def write_script(place, script, name=None):
    path = place / "video" / "scripts" / f"{name or script['slug']}.json"
    path.write_text(json.dumps(script), encoding="utf-8")


def finished(place, slug="essai", folder="out", video=None, cover=None):
    target = place / folder
    target.mkdir(parents=True, exist_ok=True)
    (target / f"{slug}-16x9.mp4").write_bytes(video or mp4())
    (target / f"{slug}-16x9-cover.jpg").write_bytes(cover or jpeg())
    return target


def load(folder, *args):
    out = StringIO()
    call_command("load_lesson_videos", str(folder), *args, stdout=out)
    return out.getvalue()


def stored(place):
    return sorted(p.name for p in (place / "media").rglob("*") if p.is_file())


def test_loads_a_video(place, topics):
    said = load(finished(place, video=mp4(seconds=54.93)))
    row = TopicVideo.objects.get()
    assert row.topic == topics["le-contraste"]
    assert (row.seconds, row.width, row.height) == (55, 1920, 1080)
    assert row.transcript == TRANSCRIPT
    assert row.video.read() == mp4(seconds=54.93)
    assert row.cover.read() == jpeg()
    assert re.fullmatch(r"lesson_videos/essai-[0-9a-f]{12}\.mp4", row.video.name)
    assert re.fullmatch(r"lesson_videos/essai-[0-9a-f]{12}\.jpg", row.cover.name)
    assert "essai: new" in said


def test_finds_the_files_in_a_subfolder(place):
    finished(place, folder="out/essai-2")
    load(place / "out")
    assert TopicVideo.objects.count() == 1


def test_the_same_files_again_change_nothing(place):
    folder = finished(place)
    load(folder)
    row, files = TopicVideo.objects.values().get(), stored(place)
    assert "essai: unchanged" in load(folder)
    assert TopicVideo.objects.values().get() == row
    assert stored(place) == files


def test_a_new_version_replaces_the_old_one(place, committed):
    committed(finished(place))
    old = TopicVideo.objects.get()
    folder = finished(place, video=mp4(seconds=40), cover=jpeg("red"))
    assert "essai: new version" in committed(folder)
    row = TopicVideo.objects.get()
    assert row.pk == old.pk
    assert row.seconds == 40
    assert row.video.name != old.video.name
    assert stored(place) == sorted([Path(row.video.name).name, Path(row.cover.name).name])


def test_a_new_cover_alone_keeps_the_video_file(place, committed):
    committed(finished(place))
    old = TopicVideo.objects.get()
    committed(finished(place, cover=jpeg("red")))
    row = TopicVideo.objects.get()
    assert row.video.name == old.video.name
    assert row.cover.name != old.cover.name
    assert len(stored(place)) == 2


def test_new_words_in_the_script_reach_the_transcript(place, committed):
    folder = finished(place)
    committed(folder)
    changed = {**SCRIPT, "scenes": [{"type": "hook", "lines": ["Autre chose."]}]}
    write_script(place, changed)
    assert "essai: new version" in committed(folder)
    assert TopicVideo.objects.get().transcript == ["Autre chose."]
    assert len(stored(place)) == 2


def test_a_file_lost_from_the_store_is_put_back(place, committed):
    folder = finished(place)
    committed(folder)
    row = TopicVideo.objects.get()
    default_storage.delete(row.video.name)
    committed(folder)
    row.refresh_from_db()
    assert row.video.read() == mp4()


def test_a_damaged_file_in_the_store_is_replaced(place, committed):
    folder = finished(place)
    committed(folder)
    row = TopicVideo.objects.get()
    Path(row.video.path).write_bytes(b"half")
    committed(folder)
    row.refresh_from_db()
    assert row.video.read() == mp4()
    assert len(stored(place)) == 2
    assert "essai: unchanged" in committed(folder)


def test_a_dry_run_writes_nothing(place):
    said = load(finished(place), "--dry-run")
    assert "essai: new" in said
    assert "Nothing was written" in said
    assert not TopicVideo.objects.exists()
    assert stored(place) == []


def test_other_topics_and_their_videos_stay_as_they_are(place, topics, committed):
    write_script(place, {**SCRIPT, "slug": "deux", "lesson": "autre"})
    finished(place)
    folder = finished(place, slug="deux", video=mp4(seconds=20))
    committed(folder)
    before = TopicVideo.objects.filter(topic=topics["autre"]).values().get()
    finished(place, video=mp4(seconds=30))
    finished(place, slug="deux", video=mp4(seconds=31))
    committed(folder, "--only", "essai")
    assert TopicVideo.objects.filter(topic=topics["autre"]).values().get() == before
    assert TopicVideo.objects.get(topic=topics["le-contraste"]).seconds == 30
    for row in TopicVideo.objects.all():
        assert default_storage.exists(row.video.name)


def test_files_shared_with_another_topic_are_kept(place, topics, committed):
    folder = finished(place)
    committed(folder)
    write_script(place, {**SCRIPT, "lesson": "autre"})
    committed(folder)  # the same video, now on another topic as well
    committed(finished(place, video=mp4(seconds=20)))
    for row in TopicVideo.objects.all():
        assert default_storage.exists(row.video.name)
        assert default_storage.exists(row.cover.name)


def refused(folder, *args):
    """Runs the command, which must end with an error; returns what it said."""
    with pytest.raises(CommandError) as caught:
        load(folder, *args)
    return str(caught.value)


def test_what_is_missing_is_named_and_the_rest_is_loaded(place):
    write_script(place, {**SCRIPT, "slug": "sans-fichier", "lesson": "autre"})
    write_script(place, {**SCRIPT, "slug": "sans-sujet", "lesson": "inconnu"})
    finished(place, slug="sans-sujet")
    said = refused(finished(place))
    assert "sans-fichier: no sans-fichier-16x9.mp4" in said
    assert "sans-sujet: there is no French topic inconnu" in said
    assert TopicVideo.objects.get().topic.slug == "le-contraste"


def test_a_dry_run_names_what_is_missing_too(place):
    empty = place / "empty"
    empty.mkdir()
    assert "no essai-16x9.mp4" in refused(empty, "--dry-run")


def test_a_missing_cover(place):
    folder = finished(place)
    (folder / "essai-16x9-cover.jpg").unlink()
    assert "no essai-16x9-cover.jpg" in refused(folder)
    assert stored(place) == []


def test_two_versions_are_not_chosen_between(place):
    finished(place, folder="videos/essai-1")
    finished(place, folder="videos/essai-2")
    said = refused(place / "videos")
    assert "essai-1/essai-16x9.mp4" in said and "essai-2/essai-16x9.mp4" in said
    assert not TopicVideo.objects.exists()


def test_a_video_and_a_cover_from_two_folders_do_not_mix(place):
    one = finished(place, folder="videos/essai-1")
    two = finished(place, folder="videos/essai-2")
    (one / "essai-16x9-cover.jpg").unlink()
    (two / "essai-16x9.mp4").unlink()
    assert "not in the same folder" in refused(place / "videos")
    assert not TopicVideo.objects.exists()


@pytest.mark.parametrize(
    "files, reason",
    [
        ({"video": b"not a video"}, "essai-16x9.mp4"),
        ({"video": mp4()[:-2]}, "essai-16x9.mp4"),
        ({"video": mp4(width=1080, height=1920)}, "1080x1920"),
        ({"cover": b"not a picture"}, "essai-16x9-cover.jpg"),
        ({"cover": jpeg()[:-200]}, "essai-16x9-cover.jpg"),
    ],
    ids=["no video", "cut video", "portrait video", "no picture", "cut picture"],
)
def test_a_damaged_or_wrong_file_changes_nothing(place, committed, files, reason):
    committed(finished(place))
    before, kept = TopicVideo.objects.values().get(), stored(place)
    assert reason in refused(finished(place, **files))
    assert TopicVideo.objects.values().get() == before
    assert stored(place) == kept


@pytest.mark.parametrize(
    "script",
    ["{", "[]", json.dumps({"lesson": "le-contraste"}), json.dumps({**SCRIPT, "scenes": []})],
    ids=["not JSON", "a list", "no scenes", "nothing said"],
)
def test_a_script_that_cannot_be_read(place, script):
    (place / "video" / "scripts" / "essai.json").write_text(script)
    assert "essai: the script" in refused(finished(place))


def test_two_scripts_for_one_topic(place):
    write_script(place, {**SCRIPT, "slug": "deux"})
    finished(place, slug="deux")
    folder = finished(place)
    said = refused(folder)
    assert "deux and essai" in said
    assert not TopicVideo.objects.exists()
    load(folder, "--only", "deux")
    assert "/deux-" in TopicVideo.objects.get().video.name


def test_an_english_topic_with_the_same_slug_is_not_taken(place, topics):
    GrammarTopic.objects.filter(slug="le-contraste").update(language="en")
    assert "no French topic" in refused(finished(place))


def test_an_unknown_name_or_folder(place):
    assert "Known: essai" in refused(finished(place), "--only", "nom")
    assert "is not a folder" in refused(place / "nowhere")


def test_a_failed_save_leaves_the_old_video_and_no_new_file(place, committed, monkeypatch):
    committed(finished(place))
    before, kept = TopicVideo.objects.values().get(), stored(place)

    def fail(*args, **kwargs):
        raise DatabaseError("no")

    monkeypatch.setattr(TopicVideo, "save", fail)
    with pytest.raises(DatabaseError):
        load(finished(place, video=mp4(seconds=20), cover=jpeg("red")))
    assert TopicVideo.objects.values().get() == before
    assert stored(place) == kept


def test_a_full_disk_leaves_the_old_video(place, committed, monkeypatch):
    committed(finished(place))
    before, kept = TopicVideo.objects.values().get(), stored(place)
    save = default_storage.save

    def fail_on_the_cover(name, content, **kwargs):
        if name.endswith(".jpg"):
            raise OSError("no space left")
        return save(name, content, **kwargs)

    monkeypatch.setattr(default_storage, "save", fail_on_the_cover, raising=False)
    with pytest.raises(OSError):
        load(finished(place, video=mp4(seconds=20), cover=jpeg("red")))
    assert TopicVideo.objects.values().get() == before
    assert stored(place) == kept


def test_it_reads_the_real_scripts_and_knows_their_captions(monkeypatch):
    """The folder in the repository, and the scenes whose big sentence is the caption."""
    monkeypatch.undo()
    root = Path(__file__).parents[4]
    assert lesson_videos.VIDEO_DIR == root / "video"
    theme = (root / "video" / "src" / "theme.mjs").read_text(encoding="utf-8")
    [own] = re.findall(r"OWN_CAPTION = (\[.*?\])", theme)
    assert json.loads(own) == list(lesson_videos.OWN_CAPTION)
    script = json.loads((root / "video/scripts/passe-compose-imparfait.json").read_text("utf-8"))
    lines = lesson_videos.transcript(script)
    assert lines[3] == "Il pleuvait. Je lisais."
    assert len(lines) == 10
