"""Atomic writes for cached TTS files."""

import os
import tempfile
from collections.abc import Callable
from pathlib import Path


def write_atomically(full_path: Path, write: Callable[[str], None]) -> None:
    """Write through a temporary file in the same folder, then rename it in.

    Two workers synthesising the same text write the same path; the rename
    means a reader never sees half a file and the last complete one wins.
    """
    fd, tmp = tempfile.mkstemp(dir=full_path.parent, suffix=".part")
    os.close(fd)
    try:
        write(tmp)
        os.replace(tmp, full_path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
