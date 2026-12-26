import os
import stat
from pathlib import Path

import pytest

from services.tts.files import write_atomically


def test_the_file_appears_whole_and_no_part_file_is_left(tmp_path):
    target = tmp_path / "clip.mp3"

    write_atomically(target, lambda tmp: Path(tmp).write_bytes(b"audio"))

    assert target.read_bytes() == b"audio"
    assert list(tmp_path.iterdir()) == [target]


def test_a_failed_write_leaves_neither_file(tmp_path):
    target = tmp_path / "clip.mp3"

    def fail(tmp):
        Path(tmp).write_bytes(b"half")
        raise RuntimeError("network")

    with pytest.raises(RuntimeError):
        write_atomically(target, fail)

    assert list(tmp_path.iterdir()) == []


def test_another_user_can_read_the_file(tmp_path):
    """nginx serves the clips, and is not the user that writes them."""
    target = tmp_path / "clip.mp3"

    write_atomically(target, lambda tmp: Path(tmp).write_bytes(b"audio"))

    assert stat.S_IMODE(target.stat().st_mode) == 0o644


def test_the_content_is_on_the_disk_before_the_name(tmp_path, monkeypatch):
    target = tmp_path / "clip.mp3"
    steps = []
    fsync, replace = os.fsync, os.replace

    def noted_fsync(fd):
        steps.append(("fsync", os.fstat(fd).st_ino, os.fstat(fd).st_size))
        fsync(fd)

    def noted_replace(source, to):
        steps.append(("replace", os.stat(source).st_ino, os.stat(source).st_size))
        replace(source, to)

    monkeypatch.setattr(os, "fsync", noted_fsync)
    monkeypatch.setattr(os, "replace", noted_replace)

    write_atomically(target, lambda tmp: Path(tmp).write_bytes(b"audio"))

    inode = target.stat().st_ino
    assert steps == [("fsync", inode, 5), ("replace", inode, 5)]
