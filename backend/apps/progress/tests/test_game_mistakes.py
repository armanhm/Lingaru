"""A mini-game round's wrong answers go to the mistake journal in one request (POST
/api/progress/mistakes/), and for a learner of French to the core's attempt record."""

from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from apps.content.models import Lesson, Topic, Vocabulary
from apps.core.models import Attempt, LearnerPointState, MapPoint
from apps.core.report.build import _daily_answers
from apps.core.report.came_back import came_back_weeks
from apps.progress.models import MistakeEntry
from apps.progress.services import GAME_MISTAKE_TYPES, MAX_GAME_MISTAKES, record_mistake

User = get_user_model()
URL = "/api/progress/mistakes/"


@pytest.fixture
def camille(db):
    return User.objects.create_user(
        username="camille_games",
        email="camille_games@example.com",
        password="pw12345!x",
        target_language="fr",
    )


@pytest.fixture
def noor(db):
    """A learner of English: journal entries, never core attempts."""
    return User.objects.create_user(
        username="noor_games",
        email="noor_games@example.com",
        password="pw12345!x",
        target_language="en",
    )


def client_for(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.fixture
def lesson(db):
    topic = Topic.objects.create(name_fr="Animaux", name_en="Animals", order=1, difficulty_level=1)
    return Lesson.objects.create(
        topic=topic, type="vocab", title="Les animaux", order=1, difficulty=1
    )


@pytest.fixture
def chien(lesson):
    return Vocabulary.objects.create(lesson=lesson, french="le chien", english="dog", gender="m")


@pytest.fixture
def maison(lesson):
    return Vocabulary.objects.create(lesson=lesson, french="la maison", english="house", gender="f")


@pytest.fixture
def english_word(db):
    topic = Topic.objects.create(
        name_fr="Maison", name_en="Home", order=1, difficulty_level=1, language="en"
    )
    lesson = Lesson.objects.create(
        topic=topic, type="vocab", title="Home", order=1, difficulty=1, language="en"
    )
    return Vocabulary.objects.create(lesson=lesson, french="house", english="maison", language="en")


def spelling(vocab, given="chein"):
    return {
        "vocabulary_id": vocab.id,
        "prompt": vocab.english,
        "user_answer": given,
        "correct_answer": vocab.french.split(" ", 1)[-1],
        "mistake_type": "spelling",
    }


# -- creating ---------------------------------------------------------------------------------


def test_a_round_saves_each_wrong_answer_with_its_game_word_and_type(camille, chien, maison):
    res = client_for(camille).post(
        URL,
        {"source": "word_scramble", "mistakes": [spelling(chien), spelling(maison, "maisno")]},
        format="json",
    )

    assert res.status_code == 201
    assert res.data == {"saved": 2}
    entries = list(MistakeEntry.objects.filter(user=camille).order_by("id"))
    assert [(e.user_answer, e.correct_answer) for e in entries] == [
        ("chein", "chien"),
        ("maisno", "maison"),
    ]
    first = entries[0]
    assert first.source == "word_scramble"
    assert first.vocabulary == chien
    assert first.prompt == "dog"
    assert first.mistake_type == "spelling"
    assert first.language == "fr"
    assert first.question is None
    assert first.reviewed is False


def test_an_entry_without_a_word_id_is_kept(camille):
    entry = {"user_answer": "la chat", "correct_answer": "le chat", "mistake_type": "gender"}

    res = client_for(camille).post(
        URL, {"source": "gender_snap", "mistakes": [entry]}, format="json"
    )

    assert res.status_code == 201
    saved = MistakeEntry.objects.get(user=camille)
    assert saved.vocabulary is None
    assert saved.prompt == ""


def test_a_skipped_answer_is_saved_with_an_empty_answer(camille, chien):
    res = client_for(camille).post(
        URL, {"source": "missing_letter", "mistakes": [spelling(chien, given="")]}, format="json"
    )

    assert res.status_code == 201
    assert MistakeEntry.objects.get(user=camille).user_answer == ""


def test_each_game_has_its_type(camille, chien):
    cases = {
        "word_scramble": "spelling",
        "missing_letter": "spelling",
        "listening_challenge": "spelling",
        "gender_snap": "gender",
        "speed_round": "meaning",
        "match_pairs": "meaning",
    }
    assert {game: types for game, types in GAME_MISTAKE_TYPES.items()} == {
        game: {kind} for game, kind in cases.items()
    }
    client = client_for(camille)
    for game, kind in cases.items():
        entry = {**spelling(chien), "mistake_type": kind}
        assert (
            client.post(URL, {"source": game, "mistakes": [entry]}, format="json").status_code
            == 201
        )
    assert set(MistakeEntry.objects.values_list("source", "mistake_type")) == set(cases.items())


# -- dedupe -----------------------------------------------------------------------------------


def test_the_same_word_twice_in_a_round_is_saved_once(camille, chien):
    res = client_for(camille).post(
        URL,
        {
            "source": "match_pairs",
            "mistakes": [
                {**spelling(chien, "cat"), "mistake_type": "meaning"},
                {**spelling(chien, "bird"), "mistake_type": "meaning"},
            ],
        },
        format="json",
    )

    assert res.status_code == 201
    assert res.data == {"saved": 1}
    assert MistakeEntry.objects.get(user=camille).user_answer == "cat"


def test_without_word_ids_the_right_answer_dedupes(camille):
    entries = [
        {"user_answer": "la chat", "correct_answer": "le chat", "mistake_type": "gender"},
        {"user_answer": "la chat", "correct_answer": "Le Chat ", "mistake_type": "gender"},
        {"user_answer": "le table", "correct_answer": "la table", "mistake_type": "gender"},
    ]

    res = client_for(camille).post(
        URL, {"source": "gender_snap", "mistakes": entries}, format="json"
    )

    assert res.data == {"saved": 2}


def test_two_rounds_each_keep_their_mistake(camille, chien):
    client = client_for(camille)
    body = {"source": "word_scramble", "mistakes": [spelling(chien)]}
    client.post(URL, body, format="json")
    client.post(URL, body, format="json")

    assert MistakeEntry.objects.filter(user=camille).count() == 2


# -- validation -------------------------------------------------------------------------------


@pytest.mark.parametrize("source", ["", "lesson_quiz", "chat", "dictation", "trivia"])
def test_only_a_game_is_a_source(camille, chien, source):
    res = client_for(camille).post(
        URL, {"source": source, "mistakes": [spelling(chien)]}, format="json"
    )

    assert res.status_code == 400
    assert not MistakeEntry.objects.exists()


@pytest.mark.parametrize("kind", ["gender", "meaning", "conjugation", "accent", ""])
def test_a_type_the_game_does_not_make_is_refused(camille, chien, kind):
    entry = {**spelling(chien), "mistake_type": kind}

    res = client_for(camille).post(
        URL, {"source": "word_scramble", "mistakes": [entry]}, format="json"
    )

    assert res.status_code == 400
    assert not MistakeEntry.objects.exists()


def test_a_word_from_another_language_is_refused_and_nothing_is_saved(camille, chien, english_word):
    res = client_for(camille).post(
        URL,
        {"source": "word_scramble", "mistakes": [spelling(chien), spelling(english_word)]},
        format="json",
    )

    assert res.status_code == 400
    assert not MistakeEntry.objects.exists()
    assert not Attempt.objects.exists()


def test_an_unknown_word_id_is_refused(camille):
    entry = {
        "vocabulary_id": 999_999,
        "user_answer": "x",
        "correct_answer": "y",
        "mistake_type": "spelling",
    }

    res = client_for(camille).post(
        URL, {"source": "word_scramble", "mistakes": [entry]}, format="json"
    )

    assert res.status_code == 400


def test_an_empty_round_and_an_oversized_one_are_refused(camille, chien):
    client = client_for(camille)
    empty = client.post(URL, {"source": "word_scramble", "mistakes": []}, format="json")
    big = client.post(
        URL,
        {"source": "word_scramble", "mistakes": [spelling(chien)] * (MAX_GAME_MISTAKES + 1)},
        format="json",
    )

    assert empty.status_code == 400
    assert big.status_code == 400
    assert not MistakeEntry.objects.exists()


def test_long_text_and_a_blank_right_answer_are_refused(camille, chien):
    client = client_for(camille)
    long_answer = client.post(
        URL, {"source": "word_scramble", "mistakes": [spelling(chien, "x" * 301)]}, format="json"
    )
    no_right = client.post(
        URL,
        {"source": "word_scramble", "mistakes": [{**spelling(chien), "correct_answer": " "}]},
        format="json",
    )

    assert long_answer.status_code == 400
    assert no_right.status_code == 400


def test_signed_out_is_refused(db, chien):
    res = APIClient().post(
        URL, {"source": "word_scramble", "mistakes": [spelling(chien)]}, format="json"
    )

    assert res.status_code in (401, 403)


# -- the journal shows them -------------------------------------------------------------------


def test_the_journal_lists_a_game_mistake_with_its_game_and_prompt(camille, chien):
    client = client_for(camille)
    entry = {**spelling(chien, "cat"), "mistake_type": "meaning", "prompt": "chien"}
    client.post(URL, {"source": "speed_round", "mistakes": [entry]}, format="json")

    res = client.get(URL, {"type": "meaning"})

    assert res.status_code == 200
    [row] = res.data["results"]
    assert row["source"] == "speed_round"
    assert row["question_prompt"] == "chien"
    assert row["user_answer"] == "cat"
    assert row["mistake_type"] == "meaning"


def test_an_entry_from_elsewhere_still_shows_its_question_or_nothing(camille):
    record_mistake(camille, None, "je achète", "j'achète", "other", source="chat")

    [row] = client_for(camille).get(URL).data["results"]

    assert row["question_prompt"] is None
    assert row["source"] == "chat"


# -- targeted practice: the core's attempts -----------------------------------------------------


@pytest.fixture
def chien_point(db):
    return MapPoint.objects.create(kind="word", key="word:chien", label_fr="chien")


def test_a_french_learner_gets_a_wrong_attempt_on_the_word(camille, chien, chien_point):
    client_for(camille).post(
        URL, {"source": "word_scramble", "mistakes": [spelling(chien)]}, format="json"
    )

    attempt = Attempt.objects.get(user=camille)
    entry = MistakeEntry.objects.get(user=camille)
    assert attempt.source == "mini_game"
    assert attempt.source_ref == f"mistake_entry:{entry.id}"
    assert attempt.is_correct is False
    assert attempt.skill == "structures"
    assert (attempt.prompt, attempt.user_answer, attempt.expected_answer) == (
        "dog",
        "chein",
        "chien",
    )
    assert list(attempt.points.all()) == [chien_point]
    state = LearnerPointState.objects.get(user=camille, point=chien_point)
    assert state.mistake_weight > 0


def test_a_listening_mistake_is_a_listening_attempt(camille, chien, chien_point):
    client_for(camille).post(
        URL, {"source": "listening_challenge", "mistakes": [spelling(chien)]}, format="json"
    )

    assert Attempt.objects.get(user=camille).skill == "listening"


def test_an_entry_without_a_word_makes_no_attempt(camille):
    entry = {"user_answer": "la chat", "correct_answer": "le chat", "mistake_type": "gender"}
    client_for(camille).post(URL, {"source": "gender_snap", "mistakes": [entry]}, format="json")

    assert MistakeEntry.objects.filter(user=camille).count() == 1
    assert not Attempt.objects.exists()


def test_a_learner_of_english_gets_nothing_saved_and_no_error(noor, english_word):
    """New features are French-only: the round is accepted and dropped."""
    res = client_for(noor).post(
        URL,
        {"source": "word_scramble", "mistakes": [spelling(english_word, "hosue")]},
        format="json",
    )

    assert res.status_code == 200
    assert res.data == {"saved": 0}
    assert not MistakeEntry.objects.exists()
    assert not Attempt.objects.exists()


def test_the_single_entry_paths_still_record_for_a_learner_of_english(noor):
    record_mistake(noor, None, "I goed", "I went", "other", source="chat")

    assert MistakeEntry.objects.get(user=noor).language == "en"


def test_match_pairs_misses_stay_in_the_journal_only(camille, chien, chien_point):
    """Most Match pairs misses are slips of memory: no core attempt."""
    entry = {**spelling(chien, "bird"), "mistake_type": "meaning"}

    res = client_for(camille).post(
        URL, {"source": "match_pairs", "mistakes": [entry]}, format="json"
    )

    assert res.status_code == 201
    assert MistakeEntry.objects.get(user=camille).source == "match_pairs"
    assert not Attempt.objects.exists()
    assert not LearnerPointState.objects.exists()


def test_a_tagging_failure_never_costs_the_journal_rows(camille, chien, caplog):
    with mock.patch("apps.core.tagging.points_for_vocabularies", side_effect=RuntimeError("chien")):
        res = client_for(camille).post(
            URL, {"source": "word_scramble", "mistakes": [spelling(chien)]}, format="json"
        )

    assert res.status_code == 201
    assert MistakeEntry.objects.filter(user=camille).count() == 1
    attempt = Attempt.objects.get(user=camille)
    assert list(attempt.points.all()) == []
    assert "RuntimeError" in caplog.text
    # The learner's words never reach the log.
    assert "chein" not in caplog.text
    assert "chien" not in caplog.text


def test_game_mistakes_stay_out_of_the_bands(camille, chien, chien_point):
    from datetime import timedelta

    from django.utils import timezone

    chien_point.cefr_level = "A1"
    chien_point.save()
    client_for(camille).post(
        URL, {"source": "listening_challenge", "mistakes": [spelling(chien)]}, format="json"
    )

    assert Attempt.objects.filter(source="mini_game").count() == 1
    assert _daily_answers(camille, timezone.now() - timedelta(days=1))["listening"] == []


def test_game_mistakes_on_a_fixed_word_do_not_count_as_it_coming_back(camille, chien, chien_point):
    """came_back_weeks counts answers on points once fixed: a game's wrong answers this
    week are not answers there, while a review's are."""
    from datetime import timedelta

    from django.utils import timezone

    from apps.core.attempts import new_ref, record_attempt

    # Wrong, then right, three weeks ago: the word was fixed.
    long_ago = timezone.now() - timedelta(weeks=3)
    for minutes, right in ((0, False), (5, True)):
        record_attempt(
            camille,
            source="core_review",
            source_ref=new_ref("review"),
            skill="structures",
            is_correct=right,
            points=[chien_point],
            created_at=long_ago + timedelta(minutes=minutes),
        )
    client = client_for(camille)
    for _ in range(3):
        client.post(URL, {"source": "word_scramble", "mistakes": [spelling(chien)]}, format="json")
    assert Attempt.objects.filter(source="mini_game").count() == 3

    this_week = came_back_weeks(camille)["weeks"][-1]
    assert this_week["answers"] == 0

    # The same wrong answer from a review does count.
    record_attempt(
        camille,
        source="core_review",
        source_ref=new_ref("review"),
        skill="structures",
        is_correct=False,
        points=[chien_point],
    )
    assert came_back_weeks(camille)["weeks"][-1]["answers"] == 1


def test_the_attempt_source_fits_its_field():
    field = Attempt._meta.get_field("source")
    assert ("mini_game", "Mini-game") in Attempt.SOURCE_CHOICES
    assert len("mini_game") <= field.max_length
    source_field = MistakeEntry._meta.get_field("source")
    for game in GAME_MISTAKE_TYPES:
        assert len(game) <= source_field.max_length


# -- memory and queries -----------------------------------------------------------------------


def test_a_round_bumps_the_chat_context_once(settings, camille, chien, maison):
    settings.LINGARU_MEMORY_ENABLED = True
    with mock.patch("services.memory.context.bump_context_version") as bump:
        with mock.patch("apps.memory.signals.bump_context_version") as signal_bump:
            client_for(camille).post(
                URL,
                {"source": "word_scramble", "mistakes": [spelling(chien), spelling(maison)]},
                format="json",
            )

    calls = bump.call_count + signal_bump.call_count
    assert 1 <= calls <= 2
    assert {c.args for c in bump.call_args_list + signal_bump.call_args_list} == {(camille.id,)}


def _words(lesson, n):
    return [
        Vocabulary.objects.create(lesson=lesson, french=f"mot{i}", english=f"word{i}")
        for i in range(n)
    ]


def _queries(user, words, game="word_scramble", kind="spelling"):
    body = {"source": game, "mistakes": [{**spelling(w, "x"), "mistake_type": kind} for w in words]}
    client = client_for(user)
    with CaptureQueriesContext(connection) as ctx:
        res = client.post(URL, body, format="json")
    assert res.status_code == 201
    return len(ctx.captured_queries)


def test_the_journal_write_costs_the_same_for_one_word_or_twenty(camille, lesson):
    # Match pairs writes no attempts: what is left is the journal's own write.
    words = _words(lesson, 21)

    one = _queries(camille, words[:1], "match_pairs", "meaning")
    twenty = _queries(camille, words[1:], "match_pairs", "meaning")

    assert one == twenty
    assert one <= 6


def test_a_french_round_grows_by_its_attempts_only(camille, lesson):
    words = _words(lesson, 11)
    for i in range(11):
        MapPoint.objects.create(kind="word", key=f"word:mot{i}", label_fr=f"mot{i}")

    one = _queries(camille, words[:1])
    ten = _queries(camille, words[1:])

    # The journal rows, the word check and the tagging are one query each whatever the
    # count; each attempt then costs record_attempt's own: 7 statements (its row, its point,
    # the learner's state on that point) and 10 savepoint statements around them.
    assert (ten - one) / 9 <= 17
