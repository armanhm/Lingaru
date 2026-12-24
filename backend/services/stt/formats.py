"""Which recordings Whisper is given, and under what name."""

# Extension -> the content type it is sent with.
CONTENT_TYPES = {
    "webm": "audio/webm",
    "mp4": "audio/mp4",
    "m4a": "audio/mp4",
    "aac": "audio/aac",
    "ogg": "audio/ogg",
    "wav": "audio/wav",
    "mp3": "audio/mpeg",
    "mpeg": "audio/mpeg",
}

# Declared content type -> extension.
EXTENSIONS = {
    "audio/webm": "webm",
    "video/webm": "webm",
    "audio/mp4": "mp4",
    "video/mp4": "mp4",
    "audio/m4a": "m4a",
    "audio/x-m4a": "m4a",
    "audio/aac": "aac",
    "audio/ogg": "ogg",
    "audio/wav": "wav",
    "audio/wave": "wav",
    "audio/x-wav": "wav",
    "audio/mpeg": "mp3",
}

# Content types that say nothing about the format.
UNKNOWN_TYPES = {"", "application/octet-stream"}


class UnsupportedAudioError(ValueError):
    def __init__(self):
        super().__init__("Unsupported audio format. Use webm, mp4, m4a, aac, ogg, wav or mp3.")


def audio_format(audio_file) -> tuple[str, str]:
    """(extension, content type) of a recording.

    The declared content type decides; without one, the file name's extension.
    A file with neither is taken for webm.
    """
    content_type = getattr(audio_file, "content_type", None)
    content_type = content_type if isinstance(content_type, str) else ""
    content_type = content_type.split(";")[0].strip().lower()

    if content_type in UNKNOWN_TYPES:
        name = getattr(audio_file, "name", None)
        name = name if isinstance(name, str) else ""
        extension = name.rpartition(".")[2].lower() if "." in name else "webm"
    else:
        extension = EXTENSIONS.get(content_type)

    if extension not in CONTENT_TYPES:
        raise UnsupportedAudioError
    return extension, CONTENT_TYPES[extension]
