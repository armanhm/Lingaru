"""Finding the lines of a script in one long recording, from the words heard in it."""

import array

import pytest

from services.stt.base import HeardWord
from services.tts.take import cut_take, find_lines, join_lines, sounds_like, wordless
from services.tts.wav import PCM

RATE = 24000
LINES = ["Il pleuvait.", "Je lisais un livre.", "Et toi ?", "Je dormais."]


def spoken(*parts):
    """Sound and the words heard in it. A part is a word, or a pause in seconds."""
    samples, words, now = array.array("h"), [], 0.0
    for part in parts:
        seconds = part if isinstance(part, float) else 0.3
        loud = not isinstance(part, float)
        samples.extend(([4000, -4000] if loud else [3, -3]) * round(seconds * RATE / 2))
        if loud:
            words.append(HeardWord(part, round(now, 3), round(now + seconds, 3)))
        now += seconds
    return PCM(samples.tobytes(), RATE), words


def cut(lines, *parts):
    pcm, words = spoken(*parts)
    return cut_take(pcm, lines, words)


def seconds(pcm):
    return len(pcm.data) / 2 / pcm.rate


def heard(text):
    return [HeardWord(word, i * 1.0, i + 0.8) for i, word in enumerate(text.split())]


CLEAN = ["Il", "pleuvait.", 0.6, "Je", "lisais", "un", "livre.", 0.6, "Et", "toi?", 0.6, "Je"]
CLEAN += ["dormais."]


def test_the_lines_are_paragraphs_with_a_pause_between_them():
    assert join_lines(["Un.", "Deux."]) == "Un.\n\n<long pause>\n\nDeux."


def test_a_clean_take_gives_every_line_with_a_small_even_margin():
    result = cut(LINES, *CLEAN)

    assert result.problems == {} and result.notes == {}
    lengths = [seconds(result.pieces[i]) for i in range(4)]
    # The words of each line, with 0.06 s of the pause on each side that has one.
    assert lengths == pytest.approx([0.66, 1.32, 0.72, 0.66], abs=0.011)


def test_a_pause_inside_a_line_may_be_longer_than_the_one_after_it():
    lines = ["Je lisais.", "À toi. Quand dormait Claire ?", "Elle dormait."]
    parts = ["Je", "lisais.", 0.3, "À", "toi.", 1.2, "Quand", "dormait", "Claire?", 0.3]
    result = cut(lines, *parts, "Elle", "dormait.")

    assert result.problems == {}
    assert seconds(result.pieces[1]) == pytest.approx(5 * 0.3 + 1.2 + 0.12, abs=0.011)
    assert seconds(result.pieces[2]) == pytest.approx(0.66, abs=0.011)


def test_word_times_that_run_into_the_pauses_do_not_move_the_cut():
    """Whisper often ends a word where the next one starts, or starts it too early."""
    lines = ["Je lisais.", "À toi. Quand ?", "Oui."]
    pcm, words = spoken("Je", "lisais.", 0.5, "À", "toi.", 1.2, "Quand?", 0.5, "Oui.")
    exact = cut_take(pcm, lines, words)
    late = [HeardWord(w.text, w.start, n.start) for w, n in zip(words, words[1:], strict=False)]
    early = [HeardWord(n.text, w.end, n.end) for w, n in zip(words, words[1:], strict=False)]

    for moved in ([*late, words[-1]], [words[0], *early]):
        result = cut_take(pcm, lines, moved)
        assert result.problems == {}
        assert [p.data for p in result.pieces.values()] == [p.data for p in exact.pieces.values()]


def test_two_lines_that_start_with_the_same_words():
    lines = ["Il a le temps.", "Il a le temps, il viendra.", "Il avait le temps."]
    parts = ["Il", "a", "le", "temps.", 0.5, "Il", "a", "le", "temps,", 0.4, "il", "viendra."]
    result = cut(lines, *parts, 0.5, "Il", "avait", "le", "temps.")

    assert result.problems == {}
    lengths = [seconds(piece) for piece in result.pieces.values()]
    assert lengths == pytest.approx([1.26, 2.32, 1.26], abs=0.011)


@pytest.mark.parametrize(
    "line,words",
    [
        ("Je lisais.", "Je lisait"),
        ("J'y pense.", "Gi pense"),
        ("J'en parle.", "Jean parle"),
        ("S'il avait le temps.", "Cil avait le temps"),
        ("Tu as 2 vélos.", "Tu as deux vélos"),
        ("Il a vingt-deux ans.", "Il a 22 ans"),
        ("Où vas-tu ?", "Ou vas tu"),
        ("Aujourd'hui.", "Aujourd ' hui"),
    ],
)
def test_another_spelling_of_the_same_sounds_is_right(line, words):
    found = find_lines([line], heard(words))
    assert found.problems == {} and found.notes == {}


def test_a_word_heard_wrongly_is_kept_and_pointed_out():
    lines = ["La leçon est sur Lingaru.", "Au revoir."]
    found = find_lines(lines, heard("La leçon est sur Lingaroo au revoir"))
    assert found.problems == {}
    assert found.notes == {0: ['"Lingaroo" was heard for "Lingaru"']}

    found = find_lines(["Si j'avais le temps."], heard("Si j'aurais le temps"))
    assert found.problems == {} and '"aurais" was heard for "avais"' in found.notes[0]

    # Nothing like the word, but the only word that can be there.
    found = find_lines(["Je pense à mon examen."], heard("Je pense à mon tambour"))
    assert found.problems == {} and "tambour" in found.notes[0][0]


def test_a_line_where_too_much_was_heard_wrongly_is_a_problem():
    found = find_lines(["Il pleuvait.", "Je lisais."], heard("Il pleuvait bonsoir tambour"))
    assert list(found.problems) == [1]


@pytest.mark.parametrize(
    "words,line,reason",
    [
        ("Il pleuvait Je lisais livre Et toi Je dormais", 1, '"un" was not heard'),
        ("Il pleuvait Je lisais un livre Je dormais", 2, "was not heard"),
        ("Il pleuvait Je lisais lisais un livre Et toi Je dormais", 1, '"lisais" was heard'),
        ("Il pleuvait Je je lisais un livre Et toi Je dormais", 1, "was heard"),
        ("Il pleuvait Je lisais un bon livre Et toi Je dormais", 1, '"bon" was heard'),
        ("Il pleuvait Je lisais un livre Et toi Je dormais bien", 3, '"bien" was heard'),
    ],
)
def test_a_missing_an_extra_or_a_repeated_word_is_a_problem_of_its_line(words, line, reason):
    found = find_lines(LINES, heard(words))
    assert list(found.problems) == [line]
    assert reason in found.problems[line]


def test_short_words_are_not_lost_in_their_neighbours():
    assert find_lines(["Tu y es."], heard("Tu es")).problems


@pytest.mark.parametrize(
    "line",
    ["J'ai mangé, et je suis partie.", "Tu y es, ou tu y vas.", "Quand Paul est arrivé, il dort."],
)
def test_no_word_can_be_dropped_or_said_twice_unseen(line):
    """ "mangé et" ends like "mangé", but it is one more word."""
    words = heard(line)
    for i in range(len(words)):
        assert find_lines([line], words[:i] + words[i + 1 :]).problems, words[i].text
        assert find_lines([line], words[: i + 1] + words[i:]).problems, words[i].text


def test_an_extra_word_between_two_lines_makes_both_uncertain():
    found = find_lines(["Il pleuvait.", "Je lisais."], heard("Il pleuvait bon Je lisais"))
    assert sorted(found.problems) == [0, 1]


def test_the_lines_around_a_bad_one_are_still_cut():
    parts = ["Il", "pleuvait.", 0.6, "Je", "livre.", 0.6, "Et", "toi?", 0.6, "Je", "dormais."]
    result = cut(LINES, *parts)
    assert list(result.problems) == [1]
    assert list(result.pieces) == [0, 2, 3]


def test_a_line_left_out_leaves_the_others_right():
    parts = ["Il", "pleuvait.", 0.6, "Je", "lisais", "un", "livre.", 0.6, "Je", "dormais."]
    result = cut(LINES, *parts)
    assert list(result.problems) == [2]
    assert list(result.pieces) == [0, 1, 3]


def test_two_lines_without_a_pause_between_them_are_not_cut():
    parts = ["Il", "pleuvait.", "Je", "lisais", "un", "livre.", 0.6, "Et", "toi?", 0.6]
    result = cut(LINES, *parts, "Je", "dormais.")
    assert sorted(result.problems) == [0, 1]
    assert "no clear pause" in result.problems[0]
    assert list(result.pieces) == [2, 3]


def test_two_pauses_that_could_both_be_the_right_one_are_not_guessed():
    """The word times cannot say which side of "toi" the line starts on."""
    pcm, words = spoken("Je", "lisais.", 0.4, "Toi", 0.4, "aussi", "tu", "lis.")
    blurred = [*words[:2], HeardWord("Toi", 0.6, 1.9), *words[3:]]
    blurred[1] = HeardWord("lisais.", 0.3, 1.4)
    result = cut_take(pcm, ["Je lisais.", "Toi aussi tu lis."], blurred)
    assert sorted(result.problems) == [0, 1]


def test_a_breath_between_two_lines_belongs_to_neither():
    pcm, words = spoken("Je", "lisais.", 0.4, "(breath)", 0.4, "Oui.")
    result = cut_take(pcm, ["Je lisais.", "Oui."], [w for w in words if w.text != "(breath)"])
    assert result.problems == {}
    assert [round(seconds(piece), 2) for piece in result.pieces.values()] == pytest.approx(
        [0.66, 0.36], abs=0.011
    )


def test_words_invented_over_silence_are_left_out():
    """Whisper may "hear" a subtitle credit in the silence after the last word."""
    pcm, words = spoken("Il", "pleuvait.", 2.0)
    ghosts = [HeardWord("Sous-titres", 1.2, 1.5), HeardWord("réalisés", 1.5, 1.9)]
    assert cut_take(pcm, ["Il pleuvait."], [*words, *ghosts]).problems == {}


def test_nothing_heard_makes_every_line_a_problem():
    assert sorted(find_lines(LINES, []).problems) == [0, 1, 2, 3]


def test_sounds_like():
    assert sounds_like("lisais", "lisait") and sounds_like("est", "et")
    assert not sounds_like("avais", "aurais") and not sounds_like("je", "j'ai")


# --- Sound without a word ----------------------------------------------------------------


def test_a_line_with_its_words_only_has_no_wordless_sound():
    assert wordless(*spoken("Je", "lisais", 0.4, "un", "livre.")) == []


def test_an_euh_between_two_pauses_is_found_even_when_a_word_is_stretched_over_it():
    pcm, words = spoken("Je", "lisais", 0.4, "euh", 0.3, "un", "livre.")
    heard_words = [w for w in words if w.text != "euh"]
    assert wordless(pcm, heard_words) == ["0.3 s of sound without a word, 1.0 s from its start"]

    je, lisais, un, livre = heard_words
    for stretched in (
        [je, HeardWord("lisais", lisais.start, un.start), un, livre],
        [je, lisais, HeardWord("un", lisais.end, un.end), livre],
        [je, HeardWord("lisais", lisais.start, un.start + 0.1), un, livre],
    ):
        assert len(wordless(pcm, stretched)) == 1


def test_the_stop_before_a_p_is_inside_the_word():
    pcm, _ = spoken("Il", 0.21, "pleuvait.")
    assert wordless(pcm, [HeardWord("Il", 0, 0.16), HeardWord("pleuvait.", 0.16, 0.81)]) == []


def test_a_word_stretched_over_the_pause_after_it_is_right():
    pcm, words = spoken("Lyon", 0.6, "J'y", "vais", 0.4, "lundi.")
    lyon, jy, vais, lundi = words
    late = [HeardWord("Lyon", lyon.start, jy.start + 0.05), jy, vais, lundi]
    assert wordless(pcm, late) == []


def test_an_euh_that_touches_the_next_word_is_found():
    pcm, words = spoken("Je", "lisais", "euh", "euh", "un", "livre.")
    assert len(wordless(pcm, [w for w in words if w.text != "euh"])) == 1


def test_word_times_that_are_a_little_off_are_not_a_wordless_sound():
    pcm, words = spoken("Je", "lisais", 0.4, "un", "livre.")
    assert wordless(pcm, [HeardWord(w.text, w.start + 0.1, w.end - 0.1) for w in words]) == []
