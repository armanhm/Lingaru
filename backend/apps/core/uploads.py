"""Saving a row together with the file a learner sent."""

import uuid
from pathlib import PurePath

from django.db import transaction
from django.db.models import FileField


def create_with_file(model, **values):
    """model.objects.create(), and no file left behind when the row is refused.

    Django writes the file before the row. A row can be refused when the account or
    the conversation is deleted while the learner's request is still running.

    The file is stored under a name of its own, so a name is never used twice: a
    file on its way out (users/leftover_files.py) is never mistaken for a new one.
    """
    for field in model._meta.fields:
        if isinstance(field, FileField) and values.get(field.name):
            file = values[field.name]
            file.name = f"{uuid.uuid4().hex}-{PurePath(file.name).name}"
    row = model(**values)
    try:
        with transaction.atomic():
            row.save(force_insert=True)
    except Exception:
        for field in model._meta.fields:
            file = getattr(row, field.name) if isinstance(field, FileField) else None
            if file and file._committed:
                _drop(file)
        raise
    return row


def _drop(file) -> None:
    from apps.users import leftover_files

    try:
        file.storage.delete(file.name)
    except Exception:
        leftover_files.plan([file.name])
