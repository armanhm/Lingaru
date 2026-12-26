"""Names of the hidden topic and lesson that hold words added from Our Notes."""

OUR_NOTES_TOPIC_NAME = "Our Notes"
OUR_NOTES_LESSON_TITLE = "Our Notes vocabulary"


def course_only(rows, topic: str = ""):
    """`rows` without the French quizzes made from Our Notes.

    They need a topic to stand in, but are not part of the French course: not in the list of
    topics, the map, a random quiz or the questions of a session. `rows` have a `language`;
    `topic` is their way to the topic, such as "topic__". English rows all stay.
    """
    return rows.exclude(**{"language": "fr", f"{topic}name_en": OUR_NOTES_TOPIC_NAME})
