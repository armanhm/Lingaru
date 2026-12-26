"""In development Django serves /media/ itself, with the ranges a video player needs."""

import pytest
from django.http import Http404
from django.test import RequestFactory
from django.utils.http import http_date

from config.dev_media import media_urlpatterns, serve_media

BYTES = bytes(range(256)) * 1000  # 256 000 bytes, more than one chunk
SIZE = len(BYTES)


@pytest.fixture
def media(tmp_path, settings):
    root = tmp_path / "media"
    (root / "lesson_videos").mkdir(parents=True)
    (root / "lesson_videos" / "a.mp4").write_bytes(BYTES)
    (root / "empty.mp4").write_bytes(b"")
    (tmp_path / "secret.txt").write_text("secret")
    settings.MEDIA_ROOT = root
    return root


def ask(path="lesson_videos/a.mp4", method="get", **headers):
    request = getattr(RequestFactory(), method)(f"/media/{path}", headers=headers)
    return serve_media(request, path)


def close(response):
    """What the server does at the end, without the signal that also closes the database."""
    for closer in response._resource_closers:
        closer()


def body(response):
    data = b"".join(response.streaming_content)
    close(response)
    return data


def test_without_a_range_the_whole_file_and_that_ranges_are_possible(media):
    response = ask()
    assert response.status_code == 200
    assert response["Accept-Ranges"] == "bytes"
    assert response["Content-Type"] == "video/mp4"
    assert response["Content-Length"] == str(SIZE)
    assert body(response) == BYTES


def test_a_voice_clip_is_served_as_mp3(media):
    (media / "audio").mkdir()
    (media / "audio" / "a.mp3").write_bytes(b"voice")
    response = ask("audio/a.mp3")
    assert response["Content-Type"] == "audio/mpeg"
    assert body(response) == b"voice"


@pytest.mark.parametrize(
    "asked, first, last",
    [
        ("bytes=0-1", 0, 1),
        ("bytes=100-99999", 100, 99999),
        ("bytes=200000-", 200000, SIZE - 1),
        ("bytes=0-", 0, SIZE - 1),
        ("bytes=-500", SIZE - 500, SIZE - 1),
        ("bytes=-9999999", 0, SIZE - 1),
        ("bytes=255999-9999999", SIZE - 1, SIZE - 1),
    ],
)
def test_one_range(media, asked, first, last):
    response = ask(range=asked)
    assert response.status_code == 206
    assert response["Content-Range"] == f"bytes {first}-{last}/{SIZE}"
    assert response["Content-Length"] == str(last - first + 1)
    assert response["Accept-Ranges"] == "bytes"
    assert response["Content-Type"] == "video/mp4"
    assert body(response) == BYTES[first : last + 1]


@pytest.mark.parametrize("asked", ["bytes=256000-", "bytes=999999-1000000", "bytes=-0"])
def test_a_range_outside_the_file(media, asked):
    response = ask(range=asked)
    assert response.status_code == 416
    assert response["Content-Range"] == f"bytes */{SIZE}"
    assert response["Accept-Ranges"] == "bytes"
    assert response.content == b""


def test_an_empty_file_has_no_range(media):
    assert ask("empty.mp4", range="bytes=0-").status_code == 416
    assert body(ask("empty.mp4")) == b""


@pytest.mark.parametrize(
    "asked",
    ["bytes=0-1,5-6", "bytes=5-2", "bytes=a-b", "bytes=-", "items=0-1", "bytes=" + "9" * 5000],
)
def test_a_range_it_does_not_know_is_ignored(media, asked):
    response = ask(range=asked)
    assert response.status_code == 200
    assert body(response) == BYTES


def test_a_range_of_an_older_version_gets_the_whole_file(media):
    now = ask(method="head")["Last-Modified"]
    assert ask(range="bytes=0-9", if_range=now).status_code == 206
    assert ask(range="bytes=0-9", if_range=http_date(0)).status_code == 200


def test_not_changed_since(media):
    now = ask(method="head")["Last-Modified"]
    assert ask(if_modified_since=now).status_code == 304


def test_head_has_the_same_headers(media):
    whole = ask(method="head")
    assert (whole.status_code, whole["Content-Length"]) == (200, str(SIZE))
    part = ask(method="head", range="bytes=0-9")
    assert (part.status_code, part["Content-Length"]) == (206, "10")
    assert part["Content-Range"] == f"bytes 0-9/{SIZE}"


def test_only_reading(media):
    assert ask(method="post").status_code == 405


@pytest.mark.parametrize(
    "path",
    [
        "../secret.txt",
        "lesson_videos/../../secret.txt",
        "/etc/hosts",
        "lesson_videos",
        "",
        "no.mp4",
        "a\x00.mp4",
    ],
)
def test_nothing_outside_the_folder_no_listing_and_no_missing_file(media, path):
    with pytest.raises(Http404):
        ask(path)


def test_a_link_out_of_the_folder_is_not_followed(media, tmp_path):
    (media / "link.txt").symlink_to(tmp_path / "secret.txt")
    with pytest.raises(Http404):
        ask("link.txt")


def test_the_file_is_closed_when_the_player_goes_away(media):
    response = ask(range="bytes=0-99999")
    part = response._resource_closers[0].__self__
    next(iter(response.streaming_content))
    assert not part.file.closed
    close(response)
    assert part.file.closed


def test_the_address_exists_in_development_only(settings):
    settings.DEBUG = False
    assert media_urlpatterns() == []
    settings.DEBUG = True
    [pattern] = media_urlpatterns()
    match = pattern.resolve("media/lesson_videos/a.mp4")
    assert match.func is serve_media
    assert match.kwargs == {"path": "lesson_videos/a.mp4"}
