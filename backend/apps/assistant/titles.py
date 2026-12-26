"""The titles of conversations: the first message, or what the app writes when no typed
message begins one, in the language of the learner's interface. Titles already stored stay as
they are."""

EXCERPT = 40
MESSAGE_EXCERPT = 50

# "voice" and "image" begin with what was said or asked; "picture" has no question.
# The French colon has its no-break space.
TITLES = {
    "en": {
        "agent": "{text}, new session",
        "voice": "Voice: {text}",
        "image": "Image: {text}",
        "picture": "Image query",
        "check": "My weak points",
    },
    "fr": {
        "agent": "{text}, nouvelle session",
        "voice": "Voix\u00a0: {text}",
        "image": "Image\u00a0: {text}",
        "picture": "Question sur une image",
        "check": "Mes points faibles",
    },
}


def message_title(said: str) -> str:
    return said[:MESSAGE_EXCERPT] + ("..." if len(said) > MESSAGE_EXCERPT else "")


def _title(user, kind: str, text: str = "") -> str:
    return TITLES["fr" if user.ui_language == "fr" else "en"][kind].format(text=text)


def agent_title(user, agent_name: str) -> str:
    return _title(user, "agent", agent_name)


def voice_title(user, said: str) -> str:
    return _title(user, "voice", said[:EXCERPT] + ("..." if len(said) > EXCERPT else ""))


def image_title(user, question: str) -> str:
    return _title(user, "image", question[:EXCERPT]) if question else _title(user, "picture")


def check_title(user) -> str:
    """The grammar coach's check, which has no topic yet."""
    return _title(user, "check")
