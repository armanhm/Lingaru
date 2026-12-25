"""The dictation check takes the clips of course sentences only."""

import pytest
from rest_framework.test import APIClient

from apps.content.models import Lesson, Topic, Vocabulary
from apps.core.models import Attempt
from apps.gamification.models import XPTransaction
from apps.media.models import AudioClip
from services.tts.service import strip_markdown
from tests.factories import UserFactory

URL = "/api/media/dictation/check/"
NOT_FOUND = {"detail": "Audio clip not found."}


@pytest.fixture
def client(db):
    client = APIClient()
    client.force_authenticate(UserFactory())
    return client


def _course_sentence(sentence, language="fr"):
    topic = Topic.objects.create(
        name_fr="T", name_en="T", order=1, difficulty_level=1, language=language
    )
    lesson = Lesson.objects.create(
        topic=topic, type="vocab", title="L", order=1, difficulty=1, language=language
    )
    return Vocabulary.objects.create(
        lesson=lesson, french="mot", english="word", example_sentence=sentence, language=language
    )


def _clip(text, language="fr", provider="gtts"):
    return AudioClip.objects.create(
        text_content=text, audio_file="audio/a.mp3", language=language, provider=provider
    )


def _check(client, clip_id, text="Bonjour"):
    return client.post(URL, {"audio_clip_id": clip_id, "user_text": text}, format="json")


@pytest.mark.parametrize("provider", ["gtts", "gemini_tts"])
def test_a_course_sentence_is_checked_with_the_id_alone(client, provider):
    _course_sentence("Il fait beau.")
    response = _check(client, _clip("Il fait beau.", provider=provider).id, "Il fait beau")
    assert response.status_code == 200
    assert response.json()["correct"] is True


@pytest.mark.parametrize(
    "sentence", ["  Il fait **très** beau.\n", "[Il](https://x.test) fait beau."]
)
def test_a_sentence_with_markdown_or_spaces_matches_its_clip(client, sentence):
    """The clip holds the text as it was read aloud, without them."""
    _course_sentence(sentence)
    assert _check(client, _clip(strip_markdown(sentence)).id).status_code == 200


def test_any_other_clip_is_answered_like_an_unknown_id(client):
    _course_sentence("Il fait beau.")
    _course_sentence("Good morning.", language="en")
    others = [
        _clip("Une phrase libre."),
        _clip("Il fait beau", provider="gtts"),
        _clip("Good morning.", language="fr"),
    ]
    unknown = _check(client, 999_999)
    assert (unknown.status_code, unknown.json()) == (404, NOT_FOUND)
    for clip in others:
        response = _check(client, clip.id)
        assert (response.status_code, response.json()) == (404, NOT_FOUND)
    assert not XPTransaction.objects.exists()
    assert not Attempt.objects.exists()


def test_a_learner_who_changed_language_can_finish_the_round(db):
    client = APIClient()
    client.force_authenticate(UserFactory(target_language="en"))
    _course_sentence("Il fait beau.")
    assert _check(client, _clip("Il fait beau.").id).status_code == 200
