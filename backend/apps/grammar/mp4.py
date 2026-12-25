"""The length and the size of an mp4, from the file's own header.

An mp4 is a row of boxes: four bytes of size, four letters of name, then the content, which
may be boxes again. `moov/mvhd` holds the length and `moov/trak/tkhd` the size of a track, so
no video library is needed.
"""

import os
import struct
from dataclasses import dataclass


class NotAnMp4(ValueError):
    pass


@dataclass(frozen=True)
class Mp4Info:
    seconds: float
    width: int
    height: int


def _read(file, shape):
    """The numbers that `shape` describes, from where the file stands."""
    data = file.read(struct.calcsize(shape))
    try:
        return struct.unpack(shape, data)
    except struct.error as exc:
        raise NotAnMp4("it stops in the middle of its header") from exc


def _boxes(file, start, end):
    """(name, start, end) of the content of each box between two places in the file."""
    while start < end:
        file.seek(start)
        size, name = _read(file, ">I4s")
        content = start + 8
        if size == 1:
            [size] = _read(file, ">Q")
            content += 8
        elif size == 0:  # to the end of the file
            size = end - start
        if start + size < content or start + size > end:
            raise NotAnMp4("it is not an mp4, or a part of it is missing")
        yield name, content, start + size
        start += size


def _seconds(file, start, end):
    if end - start < 32:
        raise NotAnMp4("its header is too short")
    file.seek(start)
    [version] = _read(file, ">B3x")
    file.seek(start + (20 if version == 1 else 12))
    scale, length = _read(file, ">IQ" if version == 1 else ">II")
    return length / scale if scale else 0


def _size(file, start, end):
    """Width and height are the last 8 bytes, with 16 bits after the point."""
    if end - start < 8:
        raise NotAnMp4("a track has no size")
    file.seek(end - 8)
    width, height = _read(file, ">II")
    return width >> 16, height >> 16


def read_mp4(file) -> Mp4Info:
    boxes = {name: place for name, *place in _boxes(file, 0, file.seek(0, os.SEEK_END))}
    if b"ftyp" not in boxes or b"moov" not in boxes:
        raise NotAnMp4("it is not an mp4")
    seconds, size = 0, (0, 0)
    for name, start, end in _boxes(file, *boxes[b"moov"]):
        if name == b"mvhd":
            seconds = _seconds(file, start, end)
        elif name == b"trak":
            for inner, inner_start, inner_end in _boxes(file, start, end):
                # A sound track has the size 0 x 0.
                if inner == b"tkhd" and not all(size):
                    size = _size(file, inner_start, inner_end)
    if not seconds or not all(size):
        raise NotAnMp4("its header gives no length or no picture")
    return Mp4Info(seconds, *size)
