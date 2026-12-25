"""Learners' files on their way out: listed first, deleted after the commit.

`plan` writes the names inside the transaction that deletes the rows. `remove`
deletes the files and then their names; what cannot be deleted stays listed, is
tried again every hour (users.remove_leftover_files) and is shown to the operator
by `manage.py leftover_files`. Names can hold a learner's words: only numbers are logged.
"""

import logging
import time
from collections.abc import Iterable
from datetime import timedelta
from itertools import batched

from django.apps import apps
from django.core.files.storage import default_storage
from django.db import DatabaseError, transaction
from django.utils import timezone

from config import heartbeat

from .data_map import FILE_TABLES, SHARED_FILES
from .models import LeftoverFile

logger = logging.getLogger(__name__)

BATCH = 500
# What one request spends on files; the hourly task does the rest.
REQUEST_SECONDS = 5


def plan(names: Iterable[str]) -> None:
    for some in batched((name for name in names if name), BATCH):
        LeftoverFile.objects.bulk_create(
            [LeftoverFile(name=name) for name in some], ignore_conflicts=True
        )


def remove_after_commit() -> None:
    transaction.on_commit(_remove_calmly)


def _remove_calmly() -> None:
    """The rows are gone and that stands, whatever happens to the files now."""
    try:
        remove(seconds=REQUEST_SECONDS)
    except Exception as exc:
        logger.error("Removing leftover files stopped: %s", type(exc).__name__)


def orphans(folder: str = "") -> Iterable[str]:
    """Files in the learners' folders that no row points at, a day old or more: left by a
    version of the app that deleted rows only. A younger one may be on its way to its row."""
    if not folder:
        for table in FILE_TABLES:
            for field in table.files:
                yield from orphans(apps.get_model(table.model)._meta.get_field(field).upload_to)
        return
    folder = folder.strip("/")
    old = timezone.now() - timedelta(days=1)
    try:
        there = default_storage.listdir(folder)[1]
    except FileNotFoundError:
        return
    for some in batched(sorted(there), BATCH):
        names = [f"{folder}/{name}" for name in some]
        used = _still_used(names)
        yield from (
            name
            for name in names
            if name not in used and default_storage.get_modified_time(name) < old
        )


def _still_used(names: list[str]) -> set[str]:
    """The names a row still points at: then the file is not ours to delete."""
    places = [(table.model, name) for table in FILE_TABLES for name in table.files]
    places += [tuple(path.rsplit(".", 1)) for path in SHARED_FILES]
    used: set[str] = set()
    for label, field in places:
        rows = apps.get_model(label)._base_manager.filter(**{f"{field}__in": names})
        used.update(rows.values_list(field, flat=True))
    return used


def _remove_one(pk: int) -> bool | None:
    """Delete one listed file; None when someone else has it in hand or is done with it.

    The row is locked from the check to the end: once the file is gone its name is
    free for a new upload, which a second remover must not take for the old file.
    """
    with transaction.atomic():
        row = LeftoverFile.objects.select_for_update(skip_locked=True).filter(pk=pk).first()
        if row is None:
            return None
        try:
            if not _still_used([row.name]):
                default_storage.delete(row.name)  # a file that is not there is fine
        except DatabaseError:
            raise
        except Exception as exc:
            row.tries += 1
            row.last_error = type(exc).__name__
            row.save(update_fields=["tries", "last_error"])
            return False
        row.delete()
        return True


def remove(*, seconds: float | None = None) -> tuple[int, int]:
    """Try every listed file once; how many went, and how many could not be deleted."""
    started = time.monotonic()
    gone = failed = 0
    for pk in LeftoverFile.objects.order_by("pk").values_list("pk", flat=True):
        if seconds is not None and time.monotonic() - started >= seconds:
            break
        done = _remove_one(pk)
        gone += done is True
        failed += done is False
        heartbeat.beat()
    if failed:
        logger.error("%d leftover files could not be deleted; see manage.py leftover_files", failed)
    return gone, failed
