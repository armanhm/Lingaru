"""A learner's own data as a ZIP, streamed while it is made.

What is given is listed in data_map.py; every query starts at the learner's id.
Rows come from the database in portions and files in pieces, so the size of the
account does not matter for the memory, and each piece tells the web worker's
master that the work goes on (config/heartbeat.py). Nothing is kept on the server.
"""

import json
import logging
import re
import zipfile
from collections import defaultdict
from collections.abc import Iterator
from datetime import datetime
from itertools import batched
from pathlib import PurePosixPath

from django.apps import apps
from django.core.files.storage import default_storage
from django.core.serializers.json import DjangoJSONEncoder

from config import heartbeat

from .data_export_readme import readme
from .data_map import (
    AREAS,
    FILE_TABLES,
    PROFILE_FIELDS,
    SETTINGS_FIELDS,
    TABLES,
    USER,
    Table,
)

logger = logging.getLogger(__name__)

ROWS = 500
PIECE = 64 * 1024
LANGUAGES = ("en", "fr")
FOLDER = "lingaru"
# Already compressed, or not worth the time.
STORED = zipfile.ZIP_STORED
PACKED = zipfile.ZIP_DEFLATED


def export_filename(now: datetime) -> str:
    return f"lingaru-{now:%Y-%m-%d}.zip"


def export_language(user, asked: str | None) -> str:
    """The README's language: the learner's, else the one the page is shown in, else English."""
    return next((code for code in (user.ui_language, asked) if code in LANGUAGES), "en")


class _Pipe:
    """The file the ZIP is written to: it only holds what was not sent yet."""

    def __init__(self):
        self._parts: list[bytes] = []
        self._size = 0

    def write(self, data) -> int:
        self._parts.append(bytes(data))
        self._size += len(data)
        return len(data)

    def flush(self) -> None:
        pass

    def take(self, at_least: int = 0) -> Iterator[bytes]:
        if self._size > at_least:
            data = b"".join(self._parts)
            self._parts.clear()
            self._size = 0
            yield data


def _json(value) -> bytes:
    text = json.dumps(value, cls=DjangoJSONEncoder, ensure_ascii=False, indent=2)
    # Text saved with half a surrogate pair cannot be written as UTF-8.
    return text.encode("utf-8", "replace")


def _path_in_zip(folder: str, pk: int, name: str) -> str:
    """The learner's file name behind the row's id: safe to unpack on any system."""
    last = PurePosixPath(name.replace("\\", "/")).name
    last = re.sub(r"^[0-9a-f]{32}-", "", last)  # ours (core/uploads.py), not the learner's
    safe = re.sub(r"[^\w.\- ]", "_", last).strip(". ")[-120:] or "file"
    return f"files/{folder}/{pk}-{safe}"


def table_rows(table: Table, user_id: int) -> Iterator[dict]:
    """The learner's rows of one table as they are given, oldest first."""
    names = ["pk", *table.fields]
    paths = ["pk", *table.fields]
    for words in table.in_words.values():
        names += words.keys()
        paths += words.values()
    names += table.files
    paths += table.files
    rows = table.rows(user_id).order_by("pk").values_list(*paths)
    for some in batched(rows.iterator(chunk_size=ROWS), ROWS):
        lists = {
            field: _lists(table, path, [row[0] for row in some])
            for field, path in table.lists.items()
        }
        for values in some:
            row = dict(zip(names, values, strict=True))
            pk = row.pop("pk")
            for field, folder in table.files.items():
                name = row.pop(field)
                row["file"] = _path_in_zip(folder, pk, name) if name else None
            for field, by_row in lists.items():
                row[field] = by_row.get(pk, [])
            yield table.clean(row) if table.clean else row


def _lists(table: Table, path: str, pks: list[int]) -> dict[int, list[str]]:
    found = defaultdict(list)
    rows = apps.get_model(table.model)._base_manager.filter(pk__in=pks)
    for pk, words in rows.exclude(**{path: None}).order_by("pk", path).values_list("pk", path):
        found[pk].append(words)
    return found


def _user_file(user_id: int, fields: tuple[str, ...]) -> bytes:
    return _json(USER.rows(user_id).values(*fields).first() or {})


def _area_file(area: str, user_id: int, counts: dict) -> Iterator[bytes]:
    """{"cards": [...], "answers": [...]}, a row at a time."""
    yield b"{"
    first_list = True
    for table in (t for t in TABLES if t.area == area):
        yield (b"" if first_list else b",") + b"\n" + _json(table.name) + b": ["
        first_list = False
        count = 0
        for row in table_rows(table, user_id):
            yield (b",\n" if count else b"\n") + _json(row)
            count += 1
        counts[area] += count
        yield b"\n]" if count else b"]"
    yield b"\n}\n"


def _learner_files(user_id: int) -> Iterator[tuple[str, str]]:
    """(name in the storage, path in the ZIP) of every file of the learner."""
    for table in FILE_TABLES:
        for field, folder in table.files.items():
            rows = table.rows(user_id).exclude(**{field: ""}).order_by("pk")
            for pk, name in rows.values_list("pk", field).iterator(chunk_size=ROWS):
                yield name, _path_in_zip(folder, pk, name)


def _pieces(name: str) -> Iterator[bytes]:
    with default_storage.open(name, "rb") as file:
        while piece := file.read(PIECE):
            yield piece


def export_zip(user, language: str, now: datetime) -> Iterator[bytes]:
    """The ZIP's bytes. The README comes last, when it is known what could not be read."""
    try:
        for data in _zip(user.pk, language, now):
            heartbeat.beat()
            yield data
    except Exception as exc:
        # The answer has begun, so it cannot become an error any more: the page sees
        # that the end of the ZIP is missing. The type only: a message can hold words.
        logger.error("Export of account %d broke off: %s", user.pk, type(exc).__name__)
        raise
    logger.info("Export of account %d finished", user.pk)


def _zip(user_id: int, language: str, now: datetime) -> Iterator[bytes]:
    pipe = _Pipe()
    counts: dict[str, int] = defaultdict(int)
    files = 0
    missing: list[str] = []

    with zipfile.ZipFile(pipe, "w") as archive:

        def entry(path: str, how: int):
            info = zipfile.ZipInfo(f"{FOLDER}/{path}", date_time=now.timetuple()[:6])
            info.compress_type = how
            info.external_attr = 0o600 << 16
            # The size is not known before it is written.
            return archive.open(info, "w", force_zip64=True)

        for path, fields in (("profile.json", PROFILE_FIELDS), ("settings.json", SETTINGS_FIELDS)):
            with entry(path, PACKED) as out:
                out.write(_user_file(user_id, fields))
            yield from pipe.take()

        for area in AREAS:
            with entry(f"{area}.json", PACKED) as out:
                for text in _area_file(area, user_id, counts):
                    out.write(text)
                    yield from pipe.take(PIECE)
            yield from pipe.take()

        for name, path in _learner_files(user_id):
            pieces = _pieces(name)
            try:
                piece = next(pieces, b"")
            except Exception:  # not there, or not readable: named in the README
                missing.append(path)
                continue
            with entry(path, STORED) as out:
                try:
                    while piece:
                        out.write(piece)
                        yield from pipe.take(PIECE)
                        piece = next(pieces, b"")
                except OSError:  # it stopped half way: the start of it is given
                    missing.append(path)
            files += 1
            yield from pipe.take()

        with entry("README.txt", PACKED) as out:
            out.write(readme(language, now, counts, files, missing).encode("utf-8", "replace"))
        yield from pipe.take()
    yield from pipe.take()
