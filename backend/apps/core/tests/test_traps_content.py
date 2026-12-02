from collections import Counter
from io import StringIO

from django.core.management import call_command

from apps.core.traps import load_traps


def _traps():
    return load_traps()


def test_shipped_traps_are_valid():
    load_traps()


def test_shipped_traps_cover_the_three_kinds():
    traps = _traps()
    kinds = Counter(t["kind"] for t in traps)
    assert kinds["false_friend"] >= 50
    assert kinds["structure"] >= 25
    assert kinds["confusable"] >= 25
    assert 110 <= len(traps) <= 130


def test_every_false_friend_has_both_directions():
    for t in _traps():
        if t["kind"] == "false_friend":
            langs = Counter(p["lang"] for p in t["pairs"])
            assert langs["fr"] >= 1 and langs["en"] >= 1, t["key"]


def test_levels_are_a1_to_b2():
    assert {t["level"] for t in _traps()} <= {"A1", "A2", "B1", "B2"}


def test_pair_forms_are_plain_words_or_short_phrases():
    for t in _traps():
        for p in t["pairs"]:
            for form in (p["wrong"], p["right"]):
                assert form == form.strip(), t["key"]
                assert "/" not in form and "..." not in form and "…" not in form, t["key"]
                assert len(form.split()) <= 4, t["key"]


def test_traps_table_lists_every_trap():
    out = StringIO()
    call_command("traps_table", stdout=out)
    lines = out.getvalue().splitlines()
    rows = [line for line in lines if line.startswith("| ")][1:]
    traps = _traps()
    assert len(rows) == len(traps)
    for row, trap in zip(rows, traps, strict=True):
        assert row.startswith(f"| {trap['key']} |")


# Right answers to a trap's own question that are not its lure: each must be accepted,
# or the learner is blamed for a trap they did not fall for.
RIGHT_ANSWERS = [
    ("ff-actuellement", 0, "à vrai dire"),
    ("ff-petrole", 0, "du carburant"),
    ("ff-petrole", 0, "du sans-plomb"),
    ("ff-patron", 0, "habitués"),
    ("ff-assumer", 0, "crois"),
    ("ff-librairie", 0, "médiathèque"),
    ("ff-eventuellement", 0, "en fin de compte"),
    ("ff-attendre", 0, "aller"),
    ("ff-monnaie", 0, "des sous"),
    ("ff-deception", 1, "duperie"),
    ("ff-deception", 1, "arnaque"),
    ("ff-decu", 0, "dupé"),
    ("ff-passer-un-examen", 0, "eu"),
    ("ff-pretendre", 0, "fait mine"),
    ("ff-lecture", 0, "cours magistral"),
    ("ff-college", 0, "la faculté"),
    ("ff-rude", 0, "malpoli"),
    ("ff-large", 0, "vaste"),
    ("ff-large", 0, "grosse"),
    ("ff-medecin", 0, "traitement"),
    ("ff-issue", 0, "pépin"),
    ("ff-resumer", 0, "continue"),
    ("ff-caution", 0, "précaution"),
    ("ff-cave", 0, "caverne"),
    ("ff-entree", 0, "plat de résistance"),
    ("st-body-parts", 0, "Je suis en train de me laver les mains"),
    ("st-no-preposition", 1, "Je suis en train de chercher mes clés"),
    ("st-avoir-lieu", 0, "se déroule"),
    ("st-avoir-lieu", 1, "se dérouler"),
    ("cf-la-la", 0, "ici"),
    ("cf-pres-pret", 1, "à côté"),
    ("cf-pres-pret", 1, "proche"),
]


def test_right_answers_to_a_traps_own_question_are_accepted():
    from apps.core.sessions.today import check_answer

    traps = {entry["key"]: entry for entry in _traps()}
    missing = []
    for key, index, answer in RIGHT_ANSWERS:
        question = traps[key]["questions"][index]
        assert question["kind"] == "short"
        if not check_answer(question, answer):
            missing.append((key, index, answer))
    assert missing == []
