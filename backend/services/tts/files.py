"""Atomic writes for cached TTS files."""

import os
import tempfile
from collections.abc import Callable
from pathlib import Path


def has_content(path: Path) -> bool:
    """Whether there is a file that holds something: an empty one is no clip."""
    try:
        return path.stat().st_size > 0
    except FileNotFoundError:
        return False


def write_atomically(full_path: Path, write: Callable[[str], None]) -> None:
    """Write through a temporary file in the same folder, then rename it in.

    Two workers synthesising the same text write the same path; the rename
    means a reader never sees half a file and the last complete one wins. The
    content is on the disk before it gets its name, so a power cut leaves no
    empty clip; and everyone may read it, as nginx runs as another user.
    """
    fd, tmp = tempfile.mkstemp(dir=full_path.parent, suffix=".part")
    os.close(fd)
    try:
        write(tmp)
        os.chmod(tmp, 0o644)
        with open(tmp, "rb+") as file:
            os.fsync(file.fileno())
        os.replace(tmp, full_path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
