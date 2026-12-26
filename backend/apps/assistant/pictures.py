"""The pictures learners ask about, kept with the turn each was sent in (web and Telegram)."""

import logging
from collections.abc import Callable, Iterator
from contextlib import contextmanager

from apps.core.uploads import create_with_file, drop_files

from .models import ImageQuery

logger = logging.getLogger(__name__)


@contextmanager
def keeping_picture() -> Iterator[Callable[..., ImageQuery]]:
    """Around the storing of a turn. Gives the function that makes its ``ImageQuery`` (called
    with the values of the row), to be called inside the turn's transaction. When the turn is
    not stored after all, the row goes with it, and its file is deleted here."""
    made: list[ImageQuery] = []

    def keep(**values) -> ImageQuery:
        made.append(create_with_file(ImageQuery, **values))
        return made[-1]

    try:
        yield keep
    except Exception:
        for image_query in made:
            _drop_if_lost(image_query)
        raise


def _drop_if_lost(image_query: ImageQuery) -> None:
    """Delete the file of a picture whose row is not there. Never raises: the caller is passing
    on the error that happened. Looked up by the file's name, which is its own; SQLite gives a
    lost row's id to the next one."""
    try:
        if not ImageQuery.objects.filter(image_file=image_query.image_file.name).exists():
            drop_files(image_query)
    except Exception as exc:
        logger.warning("Dropping a lost picture failed: %s", type(exc).__name__)
