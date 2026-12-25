"""Puts finished lesson videos (`video/`) on their grammar topics.

`check` reads everything and writes nothing; `save` writes what was checked. The files are
saved before the row names them, and the old ones go after that, so a row never points to a
file that is not there.
"""

import hashlib
import json
import os
from collections import defaultdict
from dataclasses import dataclass
from functools import partial
from pathlib import Path

from django.conf import settings
from django.core.files import File
from django.core.files.storage import default_storage
from django.db import transaction
from PIL import Image

from services.tts.video_voice import spoken_lines

from .models import GrammarTopic, TopicVideo
from .mp4 import NotAnMp4, read_mp4
from .signals import drop_unused

VIDEO_DIR = Path(settings.BASE_DIR).parent / "video"
# As in video/src/theme.mjs: in these scenes the whole sentence is one caption.
OWN_CAPTION = ("example", "both", "swap", "mistake")


class Problem(Exception):
    """Why a video cannot be loaded, in words for the person who runs the command."""


@dataclass(frozen=True)
class Source:
    """A file to store: where it is, the name it gets, and its content's hash."""

    path: Path
    name: str
    digest: str


@dataclass(frozen=True)
class Checked:
    topic: GrammarTopic
    row: TopicVideo | None
    video: Source
    cover: Source
    facts: dict  # the other fields of the row
    state: str  # "new", "new version" or "unchanged"


def scripts() -> dict[str, Path]:
    return {path.stem: path for path in sorted((VIDEO_DIR / "scripts").glob("*.json"))}


def transcript(script: dict) -> list[str]:
    """What is said, one line per caption."""
    lines = []
    for scene in script["scenes"]:
        said = spoken_lines({"scenes": [scene]})
        lines += [" ".join(said)] if scene["type"] in OWN_CAPTION else said
    return lines


def read_script(path: Path) -> tuple[str, list[str]]:
    """The slug of the script's topic, and its transcript."""
    try:
        script = json.loads(path.read_text(encoding="utf-8"))
        lesson, lines = script["lesson"], transcript(script)
    except (ValueError, KeyError, TypeError, AttributeError) as exc:
        raise Problem(f"the script cannot be read ({type(exc).__name__}: {exc})") from exc
    if not lines or not all(isinstance(line, str) and line.strip() for line in lines):
        raise Problem("the script says nothing")
    return lesson, lines


def files_in(folder: Path) -> dict[str, list[Path]]:
    """Every file in a folder and its subfolders, by name."""
    files = defaultdict(list)
    for parent, _folders, names in os.walk(folder):
        for name in names:
            files[name].append(Path(parent) / name)
    return files


def _only(files, name) -> Path:
    found = sorted(files.get(name, []))
    if not found:
        raise Problem(f"no {name} in the folder")
    if len(found) > 1:
        places = ", ".join(map(str, found))
        raise Problem(f"{name} is there {len(found)} times ({places}): name the folder of one")
    return found[0]


def _digest(file) -> str:
    return hashlib.file_digest(file, "sha256").hexdigest()


def _source(path: Path, slug: str) -> Source:
    with path.open("rb") as file:
        digest = _digest(file)
    return Source(path, f"lesson_videos/{slug}-{digest[:12]}{path.suffix}", digest)


def _stored(source: Source, current: str | None) -> str | None:
    """The name under which this very content is stored already, if it is."""
    for name in (current, source.name):
        if name and default_storage.exists(name):
            with default_storage.open(name) as file:
                if _digest(file) == source.digest:
                    return name
    return None


def check(slug: str, lesson: str, lines: list[str], files) -> Checked:
    """Everything about one video, read and compared with what is loaded. Writes nothing."""
    video = _only(files, f"{slug}-16x9.mp4")
    cover = _only(files, f"{slug}-16x9-cover.jpg")
    if video.parent != cover.parent:
        raise Problem(f"{video} and {cover} are not in the same folder")
    topic = GrammarTopic.objects.filter(slug=lesson, language="fr").first()
    if topic is None:
        raise Problem(f"there is no French topic {lesson}")

    try:
        with video.open("rb") as file:
            info = read_mp4(file)
    except NotAnMp4 as exc:
        raise Problem(f"{video.name} cannot be used: {exc}") from exc
    if info.width * 9 != info.height * 16:
        raise Problem(f"{video.name} is {info.width}x{info.height}, not 16:9")
    try:
        with Image.open(cover, formats=["JPEG"]) as picture:
            picture.load()
    except OSError as exc:
        raise Problem(f"{cover.name} is not a whole JPEG picture") from exc

    row = TopicVideo.objects.filter(topic=topic).first()
    sources = {"video": _source(video, slug), "cover": _source(cover, slug)}
    facts = {
        "seconds": max(round(info.seconds), 1),
        "width": info.width,
        "height": info.height,
        "transcript": lines,
    }
    if row is None:
        state = "new"
    elif all(getattr(row, field) == value for field, value in facts.items()) and all(
        _stored(source, getattr(row, field).name) == getattr(row, field).name
        for field, source in sources.items()
    ):
        state = "unchanged"
    else:
        state = "new version"
    return Checked(topic=topic, row=row, facts=facts, state=state, **sources)


def save(checked: Checked) -> None:
    if checked.state == "unchanged":
        return
    row = checked.row or TopicVideo(topic=checked.topic)
    before = [row.video.name, row.cover.name]
    made = []
    try:
        for field in ("video", "cover"):
            source = getattr(checked, field)
            name = _stored(source, getattr(row, field).name)
            if name is None:
                name = default_storage.get_available_name(source.name)
                made.append(name)
                with source.path.open("rb") as file:
                    name = default_storage.save(name, File(file))
            setattr(row, field, name)
        for field, value in checked.facts.items():
            setattr(row, field, value)
        with transaction.atomic():
            row.save()
    except BaseException:
        # The row still names the old files; what was made for it goes.
        drop_unused(made)
        raise
    transaction.on_commit(partial(drop_unused, before))
