"""A learner's own flashcards, saved from a tapped word on the Read pages."""

import logging
from datetime import timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.test import APIClient

from apps.bot.handlers.daily import _day_plan, daily_command
from apps.content.models import Lesson, Topic, Vocabulary
from apps.core.models import Attempt, MapPoint
from apps.gamification.models import XPTransaction
from apps.notes.views import _get_or_create_our_notes_lesson
from apps.progress.models import SRSCard
from apps.progress.services import save_word
from apps.progress.words import fold_word

User = get_user_model()

CREATE_URL = "/api/progress/srs/cards/"
SAVED_URL = "/api/progress/srs/cards/saved/"


def _payload(**overrides):
    data = {
        "word": "bibliothèque",
        "meaning": "library",
        "example": "Je vais à la bibliothèque.",
        "source": "news",
        "source_id": 7,
    }
    data.update(overrides)
    return data


def _lesson(language: str, title: str) -> Lesson:
    topic = Topic.objects.create(
        name_fr=f"Sujet {title}",
        name_en=f"Topic {title}",
        order=1,
        difficulty_level=1,
        language=language,
    )
    return Lesson.objects.create(
        topic=topic,
        type="vocab",
        title=title,
        content={},
        order=1,
        difficulty=1,
        language=language,
    )


@pytest.fixture
def user(db):
    return User.objects.create_user(
        username="camille",
        email="camille@example.com",
        password="testpass123!",
        target_language="fr",
        telegram_id=4242,
    )


@pytest.fixture
def user_en(db):
    return User.objects.create_user(
        username="lea",
        email="lea@example.com",
        password="testpass123!",
        target_language="en",
    )


@pytest.fixture
def other_user(db):
    return User.objects.create_user(
        username="noemie",
        email="noemie@example.com",
        password="testpass123!",
        target_language="fr",
    )


@pytest.fixture
def client_fr(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.fixture
def client_en(user_en):
    client = APIClient()
    client.force_authenticate(user=user_en)
    return client


@pytest.fixture
def vocab_fr(db):
    lesson = _lesson("fr", "Fruits")
    return Vocabulary.objects.create(
        lesson=lesson,
        french="Pomme",
        english="apple",
        pronunciation="/pɔm/",
        example_sentence="Je mange une pomme.",
        language="fr",
    )


@pytest.fixture
def vocab_en(db):
    lesson = _lesson("en", "Places")
    return Vocabulary.objects.create(
        lesson=lesson,
        french="gare",
        english="station",
        example_sentence="The station is near.",
        language="en",
    )


@pytest.fixture
def our_notes_row(db):
    lesson = _get_or_create_our_notes_lesson()
    return Vocabulary.objects.create(
        lesson=lesson,
        french="serendipity",
        english="serendipity",
        language="en",
    )


@pytest.fixture
def personal_card_fr(user):
    return SRSCard.objects.create(
        user=user,
        word="flâner",
        meaning="to stroll",
        example="On aime flâner le dimanche.",
        language="fr",
        source="news",
        source_id=3,
        next_review_at=timezone.now() - timedelta(hours=1),
    )


@pytest.fixture
def personal_card_plan(user, personal_card_fr):
    return _day_plan(user)


@pytest.fixture
def card_en(user):
    """camille's own card in English, the language they are not learning now."""
    return SRSCard.objects.create(
        user=user,
        word="harbour",
        meaning="port",
        language="en",
        source="news",
        source_id=1,
    )


@pytest.fixture
def other_users_card(other_user):
    return SRSCard.objects.create(
        user=other_user,
        word="soleil",
        meaning="sun",
        language="fr",
        source="lesson",
        source_id=2,
    )


def test_fold_word_nfc_case_spaces_and_apostrophes():
    assert fold_word(" L\u2019Ide\u0301e  ") == "l'idée"
    assert fold_word("pomme  de\tterre") == "pomme de terre"


@pytest.mark.django_db
def test_save_creates_a_personal_card_due_now(client_fr, user):
    response = client_fr.post(CREATE_URL, _payload(), format="json")

    assert response.status_code == 201
    assert set(response.data) == {"id", "saved", "created"}
    assert response.data["saved"] is True
    assert response.data["created"] is True
    card = SRSCard.objects.get(pk=response.data["id"])
    assert card.user == user
    assert card.vocabulary is None
    assert card.word == "bibliothèque"
    assert card.meaning == "library"
    assert card.example == "Je vais à la bibliothèque."
    assert card.source == "news"
    assert card.source_id == 7
    assert card.language == "fr"
    assert card.word_key == "bibliothèque"
    assert card.next_review_at <= timezone.now()


@pytest.mark.django_db
def test_save_twice_in_another_form_returns_the_same_card(client_fr):
    first = client_fr.post(CREATE_URL, _payload(word="Bibliothèque"), format="json")
    second = client_fr.post(CREATE_URL, _payload(word="bibliothe\u0300que"), format="json")
    third = client_fr.post(
        CREATE_URL, _payload(word="l\u2019idée", meaning="the idea"), format="json"
    )
    fourth = client_fr.post(CREATE_URL, _payload(word="L'idée", meaning="the idea"), format="json")

    assert first.status_code == 201
    assert second.status_code == 200
    assert second.data == {"id": first.data["id"], "saved": True, "created": False}
    assert third.status_code == 201
    assert fourth.status_code == 200
    assert fourth.data["id"] == third.data["id"]
    assert SRSCard.objects.count() == 2


@pytest.mark.django_db
def test_same_word_in_both_languages_is_two_cards(user):
    first, created_fr = save_word(
        user, word="table", meaning="table", example="", source="news", source_id=1
    )
    user.target_language = "en"
    user.save(update_fields=["target_language"])
    second, created_en = save_word(
        user, word="table", meaning="table", example="", source="news", source_id=1
    )

    assert created_fr is True
    assert created_en is True
    assert first.pk != second.pk
    assert {first.language, second.language} == {"fr", "en"}


@pytest.mark.django_db
def test_save_reuses_a_real_lessons_vocabulary_row(client_fr, vocab_fr):
    response = client_fr.post(
        CREATE_URL, _payload(word="pomme", meaning="apple", source="lesson"), format="json"
    )

    assert response.status_code == 201
    card = SRSCard.objects.get(pk=response.data["id"])
    assert card.vocabulary == vocab_fr
    assert card.word == ""

    again = client_fr.post(CREATE_URL, _payload(word="POMME", meaning="apple"), format="json")
    assert again.status_code == 200
    assert again.data["id"] == card.id
    assert again.data["created"] is False


@pytest.mark.django_db
def test_a_seeded_card_is_a_saved_word_once_the_learner_saves_it(client_fr, user, vocab_fr):
    card = SRSCard.objects.create(user=user, vocabulary=vocab_fr)
    assert client_fr.get(SAVED_URL, {"words": ["pomme"]}).data == {"saved": []}

    response = client_fr.post(CREATE_URL, _payload(word="pomme", meaning="apple"), format="json")

    assert response.data == {"id": card.id, "saved": True, "created": False}
    assert client_fr.get(SAVED_URL, {"words": ["pomme"]}).data == {"saved": ["pomme"]}
    card.refresh_from_db()
    first = card.saved_at
    assert first is not None

    client_fr.post(CREATE_URL, _payload(word="pomme", meaning="apple"), format="json")
    card.refresh_from_db()
    assert card.saved_at == first


@pytest.mark.django_db
def test_save_reuses_a_real_english_lesson_row_for_an_english_learner(client_en, vocab_en):
    response = client_en.post(CREATE_URL, _payload(word="Station", meaning="gare"), format="json")

    assert response.status_code == 201
    assert SRSCard.objects.get(pk=response.data["id"]).vocabulary == vocab_en


@pytest.mark.django_db
def test_save_never_reuses_the_hidden_our_notes_row(client_en, our_notes_row):
    response = client_en.post(
        CREATE_URL, _payload(word="serendipity", meaning="a happy accident"), format="json"
    )

    assert response.status_code == 201
    card = SRSCard.objects.get(pk=response.data["id"])
    assert card.vocabulary is None
    assert card.word == "serendipity"
    assert card.language == "en"


@pytest.mark.django_db
@pytest.mark.parametrize(
    "overrides",
    [
        {"word": None},
        {"meaning": "   "},
        {"example": "x" * 301},
        {"source": "blog"},
        {"source_id": 0},
    ],
    ids=["missing-word", "blank-meaning", "long-example", "bad-source", "zero-source-id"],
)
def test_save_rejects_bad_input(client_fr, overrides):
    data = _payload(**overrides)
    data = {key: value for key, value in data.items() if value is not None}

    response = client_fr.post(CREATE_URL, data, format="json")

    assert response.status_code == 400
    assert SRSCard.objects.count() == 0


@pytest.mark.django_db
def test_save_needs_a_login():
    client = APIClient()
    assert client.post(CREATE_URL, _payload(), format="json").status_code == 401
    assert client.get(SAVED_URL, {"words": ["pomme"]}).status_code == 401


@pytest.mark.django_db
def test_check_constraint_refuses_both_or_neither(user, vocab_fr):
    with pytest.raises(IntegrityError), transaction.atomic():
        SRSCard.objects.create(user=user, vocabulary=vocab_fr, word="pomme", language="fr")
    with pytest.raises(IntegrityError), transaction.atomic():
        SRSCard.objects.create(user=user)
    assert SRSCard.objects.count() == 0


@pytest.mark.django_db
def test_saved_lists_personal_and_reused_words_in_the_given_order(client_fr, vocab_fr):
    client_fr.post(CREATE_URL, _payload(word="bibliothèque"), format="json")
    client_fr.post(CREATE_URL, _payload(word="pomme", meaning="apple"), format="json")

    response = client_fr.get(
        SAVED_URL,
        {"words": ["chat", "Pomme", "bibliothe\u0300que", "BIBLIOTHÈQUE", "chien"]},
    )

    assert response.status_code == 200
    assert response.data == {"saved": ["Pomme", "bibliothe\u0300que", "BIBLIOTHÈQUE"]}


@pytest.mark.django_db
def test_saved_does_not_report_a_vocabulary_row_without_a_card(client_fr, vocab_fr):
    response = client_fr.get(SAVED_URL, {"words": ["pomme"]})
    assert response.data == {"saved": []}


@pytest.mark.django_db
def test_saved_is_the_learners_own(client_fr, other_users_card):
    response = client_fr.get(SAVED_URL, {"words": ["soleil"]})
    assert response.status_code == 200
    assert response.data == {"saved": []}


@pytest.mark.django_db
def test_saved_ignores_the_other_language(client_fr, card_en):
    response = client_fr.get(SAVED_URL, {"words": ["harbour"]})
    assert response.status_code == 200
    assert response.data == {"saved": []}


@pytest.mark.django_db
def test_saved_never_reports_the_hidden_our_notes_row(client_en, user_en, our_notes_row):
    SRSCard.objects.create(user=user_en, vocabulary=our_notes_row)
    response = client_en.get(SAVED_URL, {"words": ["serendipity"]})
    assert response.data == {"saved": []}


@pytest.mark.django_db
def test_saved_with_no_words_is_empty_and_over_200_is_400(client_fr, personal_card_fr):
    assert client_fr.get(SAVED_URL).data == {"saved": []}

    too_many = client_fr.get(SAVED_URL, {"words": [f"mot{i}" for i in range(201)]})
    assert too_many.status_code == 400

    just_enough = client_fr.get(SAVED_URL, {"words": ["flâner"] + [f"mot{i}" for i in range(199)]})
    assert just_enough.status_code == 200
    assert just_enough.data == {"saved": ["flâner"]}


@pytest.mark.django_db
def test_saved_skips_a_word_over_300_characters(client_fr, personal_card_fr):
    response = client_fr.get(SAVED_URL, {"words": ["x" * 301, "flâner"]})
    assert response.status_code == 200
    assert response.data == {"saved": ["flâner"]}


@pytest.mark.django_db
def test_due_list_includes_personal_cards_placed_by_language(client_fr, client_en):
    client_fr.post(
        CREATE_URL,
        _payload(word="flâner", meaning="to stroll", example="On aime flâner."),
        format="json",
    )
    client_en.post(
        CREATE_URL,
        _payload(word="stroll", meaning="flâner", example="We stroll on Sundays."),
        format="json",
    )

    fr_cards = client_fr.get("/api/progress/srs/due/").data["cards"]
    en_cards = client_en.get("/api/progress/srs/due/").data["cards"]

    assert len(fr_cards) == 1
    assert fr_cards[0]["french"] == "flâner"
    assert fr_cards[0]["english"] == "to stroll"
    assert fr_cards[0]["example_sentence"] == "On aime flâner."
    assert fr_cards[0]["pronunciation"] == ""
    assert len(en_cards) == 1
    assert en_cards[0]["english"] == "stroll"
    assert en_cards[0]["french"] == "flâner"
    assert en_cards[0]["example_sentence"] == "We stroll on Sundays."
    assert en_cards[0]["pronunciation"] == ""


@pytest.mark.django_db
def test_due_list_still_shows_vocabulary_cards(client_fr, user, vocab_fr, personal_card_fr):
    SRSCard.objects.create(
        user=user, vocabulary=vocab_fr, next_review_at=timezone.now() - timedelta(hours=2)
    )

    cards = client_fr.get("/api/progress/srs/due/").data["cards"]

    assert [card["french"] for card in cards] == ["Pomme", "flâner"]
    assert cards[0]["pronunciation"] == "/pɔm/"
    assert cards[0]["example_sentence"] == "Je mange une pomme."


@pytest.mark.django_db
def test_review_of_a_personal_card_awards_xp_and_records_the_attempt(
    client_fr, user, personal_card_fr
):
    response = client_fr.post(
        "/api/progress/srs/review/",
        {"card_id": personal_card_fr.id, "quality": 4},
        format="json",
    )

    assert response.status_code == 200
    assert response.data["french"] == "flâner"
    assert XPTransaction.objects.filter(user=user, activity_type="srs_review").exists()
    attempt = Attempt.objects.get(user=user, source="flashcard")
    assert attempt.prompt == "flâner"
    assert attempt.expected_answer == "to stroll"
    assert attempt.is_correct is True


@pytest.mark.django_db
@pytest.mark.asyncio
async def test_daily_list_shows_a_personal_card(user, personal_card_plan):
    update = MagicMock()
    update.effective_user.id = user.telegram_id
    update.message.reply_text = AsyncMock()
    returns = iter([user, personal_card_plan])

    def fake_sync_to_async(fn):
        return AsyncMock(return_value=next(returns))

    with patch("apps.bot.handlers.daily.db_sync_to_async", side_effect=fake_sync_to_async):
        await daily_command(update, MagicMock())

    text = update.message.reply_text.call_args[0][0]
    assert "flâner" in text
    assert "to stroll" in text


@pytest.mark.django_db
def test_save_writes_no_word_to_the_logs(client_fr, caplog):
    word = "xylographie"
    with caplog.at_level(logging.DEBUG):
        client_fr.post(CREATE_URL, _payload(word=word, meaning="woodcut"), format="json")
        client_fr.post(CREATE_URL, _payload(word=word, meaning="woodcut"), format="json")
        client_fr.get(SAVED_URL, {"words": [word]})

    assert SRSCard.objects.filter(word=word).count() == 1
    for record in caplog.records:
        assert word not in record.getMessage()
        assert "woodcut" not in record.getMessage()


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("row_word", "tapped"),
    [("école", "École"), ("état", "État"), ("été", "ÉTÉ"), ("État", "état")],
)
def test_save_reuses_a_row_whose_accented_capital_differs(client_fr, row_word, tapped):
    row = Vocabulary.objects.create(
        lesson=_lesson("fr", "Mots"), french=row_word, english="word", language="fr"
    )

    response = client_fr.post(CREATE_URL, _payload(word=tapped, meaning="word"), format="json")

    assert response.status_code == 201
    assert SRSCard.objects.get(pk=response.data["id"]).vocabulary == row
    assert SRSCard.objects.count() == 1


@pytest.mark.django_db
def test_save_stores_the_word_with_inner_spaces_collapsed(client_fr):
    response = client_fr.post(
        CREATE_URL, _payload(word="pomme   de\tterre", meaning="potato"), format="json"
    )

    assert SRSCard.objects.get(pk=response.data["id"]).word == "pomme de terre"


@pytest.mark.django_db
def test_save_needs_a_learned_language(client_fr, user):
    user.target_language = ""
    user.save(update_fields=["target_language"])

    response = client_fr.post(CREATE_URL, _payload(), format="json")

    assert response.status_code == 400
    assert SRSCard.objects.count() == 0


@pytest.mark.django_db
def test_save_word_refuses_a_blank_language(user):
    user.target_language = ""
    with pytest.raises(ValueError):
        save_word(user, word="chat", meaning="cat", example="", source="news", source_id=1)
    assert SRSCard.objects.count() == 0


@pytest.mark.django_db
def test_save_word_reraises_an_integrity_error_that_is_not_a_race(user, monkeypatch):
    def broken_create(**kwargs):
        raise IntegrityError("some other constraint")

    monkeypatch.setattr(SRSCard.objects, "create", broken_create)

    with pytest.raises(IntegrityError):
        save_word(user, word="chat", meaning="cat", example="", source="news", source_id=1)


@pytest.mark.django_db
def test_save_word_race_returns_the_winners_card(user, monkeypatch):
    # The racing save made the card between this save's lookup and its create.
    winner = SRSCard.objects.create(
        user=user, word="chat", meaning="cat", language="fr", source="news", source_id=1
    )
    real_filter = SRSCard.objects.filter
    calls = {"n": 0}

    def first_lookup_misses(*args, **kwargs):
        calls["n"] += 1
        if calls["n"] == 1:
            return SRSCard.objects.none()
        return real_filter(*args, **kwargs)

    monkeypatch.setattr(SRSCard.objects, "filter", first_lookup_misses)

    card, created = save_word(
        user, word="Chat", meaning="cat", example="", source="lesson", source_id=2
    )

    assert calls["n"] >= 2
    assert card.id == winner.id
    assert created is False
    assert SRSCard.objects.count() == 1


@pytest.mark.django_db
def test_review_of_an_english_card_tags_no_french_point(client_fr, user):
    # A card saved while camille learned English, reviewed now they learn French
    # (attempts are kept for learners of French only). "pain" is the English
    # word (la douleur) and also a French lemma (bread): the card's French side
    # is "douleur", so only that is tagged.
    bread = MapPoint.objects.create(kind="word", key="word:pain", label_fr="pain", cefr_level="A1")
    ache = MapPoint.objects.create(
        kind="word", key="word:douleur", label_fr="douleur", cefr_level="B1"
    )
    card = SRSCard.objects.create(
        user=user, word="pain", meaning="douleur", language="en", source="news", source_id=1
    )

    response = client_fr.post(
        "/api/progress/srs/review/", {"card_id": card.id, "quality": 4}, format="json"
    )

    assert response.status_code == 200
    attempt = Attempt.objects.get(user=user, source="flashcard")
    points = set(attempt.points.all())
    assert bread not in points
    assert points == {ache}
