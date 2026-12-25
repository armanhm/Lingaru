"""The length and the size of a video, read from its own header."""

import io

import pytest

from apps.grammar.mp4 import NotAnMp4, read_mp4

from .video_files import big_box, box, mp4, mvhd, track


def test_reads_length_and_size():
    info = read_mp4(io.BytesIO(mp4(seconds=54.93, width=1920, height=1080)))
    assert info.seconds == pytest.approx(54.93, abs=0.01)
    assert (info.width, info.height) == (1920, 1080)


def test_reads_the_64_bit_forms():
    info = read_mp4(io.BytesIO(mp4(seconds=7200, version=1)))
    assert info.seconds == 7200


def test_the_header_may_come_after_the_picture():
    data = (
        box(b"ftyp", b"isom")
        + big_box(b"mdat", bytes(500))
        + box(b"moov", mvhd(12) + track(1280, 720))
    )
    info = read_mp4(io.BytesIO(data))
    assert (info.seconds, info.width, info.height) == (12, 1280, 720)


@pytest.mark.parametrize(
    "data",
    [
        b"",
        b"not a video at all, only text",
        mp4()[:-3],
        mp4()[:60],
        box(b"ftyp", b"isom") + box(b"mdat", b"x"),
        box(b"moov", mvhd(12) + track(1280, 720)),
        box(b"ftyp", b"isom") + box(b"moov", mvhd(12)),
        box(b"ftyp", b"isom") + box(b"moov", track(1280, 720)),
        box(b"ftyp", b"isom") + box(b"moov", box(b"mvhd", b"") + track(1280, 720)),
        box(b"ftyp", b"isom") + box(b"moov", mvhd(12) + box(b"trak", box(b"tkhd", b"abc"))),
        mp4(seconds=0),
        mp4(width=0, height=0),
    ],
    ids=[
        "empty",
        "text",
        "cut at the end",
        "cut in the header",
        "no header",
        "no file type",
        "no track",
        "no length box",
        "short length box",
        "short track box",
        "no length",
        "no picture",
    ],
)
def test_refuses_what_is_not_a_whole_video(data):
    with pytest.raises(NotAnMp4):
        read_mp4(io.BytesIO(data))
