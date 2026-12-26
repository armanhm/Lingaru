"""The start of a note, cut for its card (issue #202)."""

import pytest

from apps.my_notes.models import MyNote
from apps.my_notes.serializers import PREVIEW_LENGTH, MyNoteListSerializer


def preview(body):
    return MyNoteListSerializer(MyNote(title="n", body_markdown=body)).data["body_preview"]


def cut_after(shown):
    """A note whose first PREVIEW_LENGTH characters end with `shown`."""
    lead = "a" * (PREVIEW_LENGTH - len(shown) - 1) + " "
    return lead, preview(lead + shown + "xyz and the rest of the note")


@pytest.mark.parametrize(
    "shown, expected",
    [
        ("**bien que", "**bien que**"),
        ("**bien ", "**bien**"),
        ("**bien*", "**bien**"),
        ("**bien** et **quoi", "**bien** et **quoi**"),
        ("**bien *que", "**bien *que***"),
        ("*bien que", "*bien que*"),
        ("~~bien que", "~~bien que~~"),
        ("`bien que", "`bien que`"),
        ("bien **", "bien"),
        ("**bien** que", "**bien** que"),
        ("2 * 3 et ____ que", "2 * 3 et ____ que"),
        ("**bien *que*** et", "**bien *que*** et"),
        ("***bien que", "***bien que***"),
        ("5*3 = 15 et", "5*3 = 15 et"),
        ("(*) voir", "(*) voir"),
        ("mot*, et", "mot*, et"),
        ("l'*imparfait", "l'*imparfait*"),
        ("(*bien", "(*bien*"),
        ("parl**er", "parl**er**"),
        ("`a **b", "`a **b`"),
        ("`a *b` et *que", "`a *b` et *que*"),
        ("**bien\n* que", "**bien\n* que"),
    ],
)
def test_marks_cut_open_are_closed(shown, expected):
    lead, text = cut_after(shown)
    assert text == lead + expected


@pytest.mark.parametrize("body", ["", "Un **mot", "a" * (PREVIEW_LENGTH - 6) + " **mot"])
def test_a_note_that_fits_is_left_as_written(body):
    assert preview(body) == body
