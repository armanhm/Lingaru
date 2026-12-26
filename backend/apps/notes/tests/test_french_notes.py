"""Our Notes for learners of French: every action follows the note's language."""

import json
from datetime import date
from unittest import mock

import pytest
from rest_framework.test import APIClient

from apps.content.models import Lesson, Question, Topic, Vocabulary
from apps.core.map_builder import build_map
from apps.core.models import Attempt, MapPoint
from apps.core.sessions.items import bank_questions
from apps.notes.bank_fr import with_english
from apps.notes.models import Note, NoteWord
from apps.progress.daily import day_plan
from apps.progress.models import SRSCard
from apps.progress.services import SavedWord, save_words
from services.llm.base import LLMResponse
from tests.factories import UserFactory

QUIZ = json.dumps(
    [
        {
            "prompt": "Que veut dire « bosser » ?",
            "correct_answer": "travailler",
            "wrong_answers": ["dormir", "manger", "courir"],
        }
    ]
)


@pytest.fixture
def learner(db):
    return UserFactory(target_language="fr")


@pytest.fixture
def client(learner):
    client = APIClient()
    client.force_authenticate(learner)
    return client


def _note(words, language="fr", number=3):
    note = Note.objects.create(
        note_number=number, date=date(2026, 12, 25), title="Au travail", language=language
    )
    for order, (word, definition, english, example) in enumerate(words):
        NoteWord.objects.create(
            note=note,
            word=word,
            definition=with_english(definition, english),
            example=example,
            order=order,
        )
    return note


@pytest.fixture
def note(db):
    return _note(
        [
            ("bosser", "(Familier) Travailler.", "to work", "Je bosse tard."),
            ("une boîte", "(Familier) Une entreprise.", "a company", "Ma boîte est petite."),
            ("râler", "(Familier) Se plaindre.", "to moan", "Il râle."),
        ]
    )


@pytest.fixture
def ai():
    fake = mock.Mock()
    with mock.patch("apps.notes.views.create_llm_router", return_value=fake):
        yield fake


def _reply(text):
    return LLMResponse(content=text, provider="gemini", tokens_used=1)


@pytest.fixture
def real_lesson(db):
    topic = Topic.objects.create(
        name_fr="Le travail", name_en="Work", order=1, difficulty_level=3, language="fr"
    )
    return Lesson.objects.create(
        topic=topic, type="vocab", title="Mots", order=1, difficulty=3, language="fr"
    )


# Reading


def test_the_list_has_the_titles_and_no_date(client, note):
    assert client.get("/api/notes/").json() == [
        {"id": note.id, "note_number": 3, "date": None, "title": "Au travail", "word_count": 3}
    ]


def test_a_note_gives_the_english_meaning_apart(client, note):
    data = client.get(f"/api/notes/{note.id}/").json()
    assert data["date"] is None
    first = data["words"][0]
    assert first["definition"] == "(Familier) Travailler."
    assert first["english"] == "to work"


@pytest.mark.django_db
def test_an_english_note_reads_as_before():
    note = Note.objects.create(note_number=1, date=date(2022, 8, 5), language="en")
    word = NoteWord.objects.create(note=note, word="call off", definition="cancel")
    client = APIClient()
    client.force_authenticate(UserFactory(target_language="en"))
    assert client.get("/api/notes/").json()[0]["date"] == "2022-08-05"
    assert client.get(f"/api/notes/{note.id}/").json() == {
        "id": note.id,
        "note_number": 1,
        "date": "2022-08-05",
        "title": "",
        "words": [
            {"id": word.id, "word": "call off", "definition": "cancel", "example": "", "order": 0}
        ],
    }


# Flashcards


def test_the_words_become_the_learners_own_french_cards(client, learner, note):
    response = client.post(f"/api/notes/{note.id}/add-to-srs/")

    assert response.json() == {"created": 3, "existing": 0}
    cards = SRSCard.objects.filter(user=learner).order_by("pk")
    assert [(c.french_text, c.english_text, c.example_text) for c in cards] == [
        ("bosser", "to work", "Je bosse tard."),
        ("une boîte", "a company", "Ma boîte est petite."),
        ("râler", "to moan", "Il râle."),
    ]
    assert all(c.language == "fr" and c.saved_at and c.last_reviewed_at is None for c in cards)
    # Nothing shared is made: the games, the map and the word of the day read those tables.
    assert not Vocabulary.objects.exists()
    assert not Topic.objects.exists()


def test_the_new_cards_come_first_in_the_day_in_the_notes_order(client, learner, note, real_lesson):
    seeded = Vocabulary.objects.create(
        french="le bureau", english="the office", language="fr", lesson=real_lesson
    )
    SRSCard.objects.create(user=learner, vocabulary=seeded)
    client.post(f"/api/notes/{note.id}/add-to-srs/")
    words = [card.french_text for card in day_plan(learner).cards]
    assert words == ["bosser", "une boîte", "râler", "le bureau"]


def test_adding_twice_makes_no_second_card_and_keeps_the_schedule(client, learner, note):
    client.post(f"/api/notes/{note.id}/add-to-srs/")
    SRSCard.objects.filter(word="bosser").update(stability=9, repetitions=2)

    response = client.post(f"/api/notes/{note.id}/add-to-srs/")

    assert response.json() == {"created": 0, "existing": 3}
    assert SRSCard.objects.filter(user=learner).count() == 3
    assert SRSCard.objects.get(word="bosser").repetitions == 2


def test_a_word_the_lessons_teach_uses_that_card(client, learner, note, real_lesson):
    taught = Vocabulary.objects.create(
        french="Râler", english="to grumble", language="fr", lesson=real_lesson
    )
    seeded = SRSCard.objects.create(user=learner, vocabulary=taught)
    also = Vocabulary.objects.create(
        french="bosser", english="to work", language="fr", lesson=real_lesson
    )

    response = client.post(f"/api/notes/{note.id}/add-to-srs/")

    assert response.json() == {"created": 2, "existing": 1}
    seeded.refresh_from_db()
    assert seeded.saved_at is not None
    assert SRSCard.objects.filter(user=learner, vocabulary=also).exists()
    assert list(SRSCard.objects.filter(vocabulary=None).values_list("word", flat=True)) == [
        "une boîte"
    ]


def test_a_word_saved_from_an_article_is_not_doubled(client, learner, note):
    SRSCard.objects.create(
        user=learner, word="Une boîte", meaning="a box", language="fr", source="news", source_id=1
    )
    response = client.post(f"/api/notes/{note.id}/add-to-srs/")
    assert response.json() == {"created": 2, "existing": 1}


def test_cards_of_other_learners_do_not_count(client, note):
    other = UserFactory(target_language="fr")
    SRSCard.objects.create(user=other, word="bosser", meaning="to work", language="fr")
    assert client.post(f"/api/notes/{note.id}/add-to-srs/").json()["created"] == 3


def test_the_queries_do_not_grow_with_the_words(client, django_assert_max_num_queries):
    long = _note([(f"mot {i}", "Un mot.", "a word", f"Le mot {i}.") for i in range(15)])
    with django_assert_max_num_queries(9):
        assert client.post(f"/api/notes/{long.id}/add-to-srs/").json()["created"] == 15


def test_a_word_without_english_shows_its_definition_cut_to_the_card(client, learner):
    # A word added in the admin has no "(EN : ...)" and may be longer than a card holds.
    note = _note([("flâner", "Se promener. " * 40, "", "Il flâne. " * 40)])

    client.post(f"/api/notes/{note.id}/add-to-srs/")

    card = SRSCard.objects.get(user=learner)
    assert card.meaning.startswith("Se promener.")
    assert len(card.meaning) == len(card.example) == 300


def test_a_note_without_words_adds_nothing(client):
    assert client.post(f"/api/notes/{_note([]).id}/add-to-srs/").json() == {
        "created": 0,
        "existing": 0,
    }


# The assistant and the quiz


def test_the_assistant_is_a_french_tutor(client, note, ai):
    ai.generate.return_value = _reply("« Bosser », c'est travailler.")
    client.post(f"/api/notes/{note.id}/ask/", {"question": "Et bosser ?"}, format="json")
    prompt = ai.generate.call_args.kwargs["system_prompt"]
    assert "French vocabulary tutor" in prompt
    assert "English vocabulary" not in prompt
    assert "Au travail" in prompt
    assert "une boîte" in prompt


def test_the_quiz_is_french(client, note, ai):
    ai.generate.return_value = _reply(QUIZ)
    response = client.post(f"/api/notes/{note.id}/generate-quiz/")

    assert response.status_code == 201
    prompt = ai.generate.call_args.kwargs["system_prompt"]
    assert "French vocabulary" in prompt
    assert "in French" in prompt
    lesson = Lesson.objects.get(pk=response.json()["lesson_id"])
    assert (lesson.language, lesson.title) == ("fr", "Quiz : Au travail")
    assert lesson.content == {"note_id": note.id, "note_number": 3}
    assert (lesson.topic.language, lesson.topic.name_fr) == ("fr", "Nos notes")
    assert Question.objects.get(lesson=lesson).language == "fr"
    # The quiz page can open it.
    start = client.post("/api/practice/quiz/start/", {"lesson_id": lesson.id}, format="json")
    assert start.status_code == 201


@pytest.fixture
def quiz_lesson(client, note, ai):
    ai.generate.return_value = _reply(QUIZ)
    return Lesson.objects.get(
        pk=client.post(f"/api/notes/{note.id}/generate-quiz/").json()["lesson_id"]
    )


def test_the_quizzes_stay_out_of_the_french_course(client, quiz_lesson):
    from apps.bot.handlers.quiz import pick_quiz_lesson

    build_map()
    assert client.get("/api/content/topics/").json() == []
    assert not MapPoint.objects.filter(topic=quiz_lesson.topic).exists()
    assert not bank_questions().exists()
    assert client.get("/api/practice/quiz/random-lesson/").status_code == 404
    assert pick_quiz_lesson(None, "fr") is None


@pytest.mark.django_db
def test_the_english_topic_shows_where_it_did(ai):
    from apps.bot.handlers.quiz import pick_quiz_lesson

    note = _note([("call off", "cancel", "", "")], language="en")
    client = APIClient()
    client.force_authenticate(UserFactory(target_language="en"))
    ai.generate.return_value = _reply(QUIZ)
    lesson_id = client.post(f"/api/notes/{note.id}/generate-quiz/").json()["lesson_id"]

    assert Lesson.objects.get(pk=lesson_id).title == "Quiz: Note 3"
    assert [t["name_en"] for t in client.get("/api/content/topics/").json()] == ["Our Notes"]
    assert client.get("/api/practice/quiz/random-lesson/").json()["lesson_id"] == lesson_id
    assert pick_quiz_lesson(None, "en").id == lesson_id


@pytest.mark.django_db
def test_an_english_note_asks_the_ai_exactly_as_before(ai):
    note = _note(
        [("call off", "cancel (EN : no)", "", "They called it off."), ("odd", "", "", "")], "en"
    )
    client = APIClient()
    client.force_authenticate(UserFactory(target_language="en"))
    ai.generate.return_value = _reply(QUIZ)

    client.post(f"/api/notes/{note.id}/ask/", {"question": "Why?"}, format="json")
    client.post(f"/api/notes/{note.id}/generate-quiz/")

    ask, quiz = (call.kwargs for call in ai.generate.call_args_list)
    words = "- call off; definition: cancel (EN : no); example: They called it off.\n- odd"
    assert ask["system_prompt"] == (
        "You are an English vocabulary tutor helping a learner study a single study note. The "
        "note contains a list of words, with optional definitions and examples. Answer the "
        "learner's question using ONLY the words in this note as context. If the question is "
        "unrelated to the note's words, gently steer back. Keep replies short and clear.\n\n"
        f"Note number: 3\nTitle: Au travail\nWords in this note:\n{words}"
    )
    assert quiz["system_prompt"] == (
        "You are a quiz generator for English vocabulary. Generate between 5 and 10 "
        "multiple-choice questions covering the words in the provided note. Each question must "
        "have exactly 4 choices (one correct, three plausible distractors). Return ONLY a JSON "
        'array, no prose, no fences. Each item must have the shape: {"prompt": "...", '
        '"correct_answer": "...", "wrong_answers": ["...", "...", "..."], "explanation": "..."}.'
    )
    assert quiz["messages"][0]["content"] == (
        f"Words from study note #3:\n{words}\n\n"
        "Produce 5 to 10 multiple-choice questions covering these words."
    )


def test_the_ai_never_sees_how_the_english_meaning_is_stored(client, note, ai):
    ai.generate.return_value = _reply("Oui.")
    client.post(f"/api/notes/{note.id}/ask/", {"question": "Et bosser ?"}, format="json")
    prompt = ai.generate.call_args.kwargs["system_prompt"]
    assert "(EN :" not in prompt
    assert (
        "- bosser; definition: (Familier) Travailler.; English: to work; example: Je bosse tard."
    ) in prompt

    # An AI that copies what it reads into its questions.
    def copy(messages, system_prompt):
        lines = messages[0]["content"].splitlines()
        copied = [line for line in lines if line.startswith("- ")]
        return _reply(
            json.dumps(
                [
                    {
                        "prompt": line,
                        "correct_answer": line,
                        "wrong_answers": copied,
                        "explanation": line,
                    }
                    for line in copied
                ]
            )
        )

    ai.generate.side_effect = copy
    client.post(f"/api/notes/{note.id}/generate-quiz/")
    assert "(EN :" not in str(ai.generate.call_args)
    questions = Question.objects.all()
    assert len(questions) == 3
    for q in questions:
        assert "(EN :" not in f"{q.prompt}{q.correct_answer}{q.wrong_answers}{q.explanation}"


def test_the_quiz_is_asked_for_without_long_dashes(client, note, ai):
    ai.generate.return_value = _reply(QUIZ)
    client.post(f"/api/notes/{note.id}/generate-quiz/")
    assert "Never use a long dash." in ai.generate.call_args.kwargs["system_prompt"]


def _question(wrong, prompt="Que veut dire « bosser » ?"):
    return {"prompt": prompt, "correct_answer": "travailler", "wrong_answers": wrong}


def test_a_question_without_a_real_wrong_answer_is_dropped(client, note, ai):
    same = ["Travailler.", " ", 3]
    ai.generate.return_value = _reply(
        json.dumps([_question([]), _question(same), _question([*same, "dormir"], "Gardée ?")])
    )
    response = client.post(f"/api/notes/{note.id}/generate-quiz/")
    assert response.json()["question_count"] == 1
    kept = Question.objects.get()
    assert (kept.prompt, kept.wrong_answers) == ("Gardée ?", ["dormir"])


def test_a_quiz_with_no_question_left_is_refused_by_the_check_too(client, note):
    fake = mock.Mock()
    fake.generate.return_value = _reply(json.dumps([_question(["travailler"])]))
    with mock.patch("apps.notes.views.create_llm_router", return_value=fake) as factory:
        response = client.post(f"/api/notes/{note.id}/generate-quiz/")
    assert response.status_code == 502
    assert not Lesson.objects.exists()
    check = factory.call_args.kwargs["check"]
    assert check(json.dumps([_question(["travailler"])])) is False
    assert check(QUIZ) is True


def test_two_topics_made_at_the_same_moment_do_not_stop_the_quiz(client, note, ai):
    first, _ = (
        Topic.objects.create(
            name_fr="Nos notes", name_en="Our Notes", language="fr", order=9999, difficulty_level=1
        )
        for _ in range(2)
    )
    ai.generate.return_value = _reply(QUIZ)
    response = client.post(f"/api/notes/{note.id}/generate-quiz/")
    assert response.status_code == 201
    assert Lesson.objects.get().topic == first


def test_the_topic_of_the_quizzes_cannot_be_opened(client, quiz_lesson):
    assert client.get(f"/api/content/topics/{quiz_lesson.topic_id}/").status_code == 404
    assert client.get(f"/api/content/lessons/{quiz_lesson.id}/").status_code == 200


def _start(client, lesson):
    return client.post("/api/practice/quiz/start/", {"lesson_id": lesson.id}, format="json").json()


def test_a_quiz_says_which_french_note_it_is_from(client, note, quiz_lesson, real_lesson):
    assert _start(client, quiz_lesson)["note_id"] == note.id
    Question.objects.create(
        lesson=real_lesson, type="mcq", prompt="?", correct_answer="a", difficulty=1
    )
    assert _start(client, real_lesson)["note_id"] is None


@pytest.mark.parametrize("word", ["avoir le bras long", "une boîte", "Bosser"])
def test_a_card_counts_for_its_whole_word_only(client, learner, word):
    def point(lemma, rank=500):
        return MapPoint.objects.create(
            kind="word", key=f"word:{lemma}", label_fr=lemma, frequency_rank=rank
        )

    for lemma in ("bras", "long", "avoir", "boîte", "bosser"):
        point(lemma)
    save_words(learner, [SavedWord(word, "x", "y")])
    card = SRSCard.objects.get(user=learner)
    client.post("/api/progress/srs/review/", {"card_id": card.id, "quality": 4}, format="json")

    keys = [p.key for p in Attempt.objects.get(user=learner).points.all()]
    assert (
        keys
        == {
            "avoir le bras long": [],
            "une boîte": ["word:boîte"],
            "Bosser": ["word:bosser"],
        }[word]
    )
