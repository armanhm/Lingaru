"""/media/ in development, with range requests.

A video player asks for parts of a file to jump, and Safari plays nothing without them.
nginx answers such requests; Django's own view for development does not. This one answers
as nginx does. It exists only with DEBUG, never in production.
"""

import re
from pathlib import Path

from django.conf import settings
from django.http import Http404, HttpResponse, StreamingHttpResponse
from django.urls import re_path
from django.views.decorators.http import require_safe
from django.views.static import serve

# One range: "bytes=0-99", "bytes=100-" or "bytes=-500" (the last 500 bytes).
ONE_RANGE = re.compile(r"bytes=([0-9]{0,18})-([0-9]{0,18})")
CHUNK = 64 * 1024


class FilePart:
    """`length` bytes of an open file from `start`; closing it closes the file."""

    def __init__(self, file, start, length):
        self.file, self.start, self.length = file, start, length

    def __iter__(self):
        self.file.seek(self.start)
        left = self.length
        while left and (chunk := self.file.read(min(left, CHUNK))):
            left -= len(chunk)
            yield chunk

    def close(self):
        self.file.close()


def _asked_part(request, response, size):
    """(first, last) as asked, None for the whole file. `first` may lie outside the file."""
    asked = ONE_RANGE.fullmatch(request.headers.get("Range", ""))
    if asked is None or request.headers.get("If-Range") not in (None, response["Last-Modified"]):
        return None
    first, last = asked.groups()
    if not first:
        # The last bytes; none of them is a part outside the file.
        return (max(size - int(last), 0), size - 1) if last else None
    if last and int(last) < int(first):
        return None
    return int(first), min(int(last), size - 1) if last else size - 1


@require_safe
def serve_media(request, path):
    root = Path(settings.MEDIA_ROOT).resolve()
    try:
        inside = (root / path).resolve().is_relative_to(root)
    except ValueError:  # a null byte
        inside = False
    if not inside:
        raise Http404
    response = serve(request, path, document_root=root)
    if not response.streaming:  # 304
        return response

    response["Accept-Ranges"] = "bytes"
    size = int(response["Content-Length"])
    part = _asked_part(request, response, size)
    if part is None:
        return response
    first, last = part
    if first >= size:
        response.file_to_stream.close()
        return HttpResponse(
            status=416, headers={"Content-Range": f"bytes */{size}", "Accept-Ranges": "bytes"}
        )
    length = last - first + 1
    return StreamingHttpResponse(
        FilePart(response.file_to_stream, first, length),
        status=206,
        headers={
            "Content-Type": response["Content-Type"],
            "Content-Length": str(length),
            "Content-Range": f"bytes {first}-{last}/{size}",
            "Last-Modified": response["Last-Modified"],
            "Accept-Ranges": "bytes",
        },
    )


def media_urlpatterns():
    if not settings.DEBUG:
        return []
    prefix = re.escape(settings.MEDIA_URL.lstrip("/"))
    return [re_path(rf"^{prefix}(?P<path>.*)$", serve_media)]
