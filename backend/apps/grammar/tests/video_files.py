"""Small files that look like a finished lesson video, for the tests."""

import io
import struct

from PIL import Image


def box(kind: bytes, content: bytes) -> bytes:
    return struct.pack(">I4s", 8 + len(content), kind) + content


def big_box(kind: bytes, content: bytes) -> bytes:
    """The same box with its size written in 64 bits."""
    return struct.pack(">I4sQ", 1, kind, 16 + len(content)) + content


def mvhd(seconds, scale=600, version=0):
    length = round(seconds * scale)
    if version == 1:
        head = struct.pack(">B3xQQIQ", 1, 0, 0, scale, length)
    else:
        head = struct.pack(">B3xIIII", 0, 0, 0, scale, length)
    return box(b"mvhd", head + bytes(80))


def track(width, height):
    size = struct.pack(">II", width << 16, height << 16)
    return box(b"trak", box(b"tkhd", bytes(76) + size))


def mp4(seconds=55, width=1920, height=1080, picture=b"picture", version=0):
    """The sound track comes first, so a reader must look for the one with a picture."""
    moov = box(b"moov", mvhd(seconds, version=version) + track(0, 0) + track(width, height))
    return box(b"ftyp", b"isom" + bytes(4)) + moov + box(b"mdat", picture)


def jpeg(colour="navy", size=(64, 36)):
    out = io.BytesIO()
    Image.new("RGB", size, colour).save(out, "JPEG")
    return out.getvalue()
