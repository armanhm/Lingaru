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
