"""The conjugation questions: what they ask, and which answers are right.

A question is one form: "Conjugate avoir (present, j')", answered "ai". The forms come from
the hand-checked tables in data/conjugations_fr.json (seed_conjugations). A question keeps
one plain form ("suis allé"); the tables also write the agreement ("suis allé(e)").
"""

import json
import re
from functools import lru_cache
from pathlib import Path

from django.conf import settings
from django.core.cache import cache

from apps.content.models import Question
from apps.core.grading import Strictness, answers_match, strip_accents, tidy

TABLES_PATH = Path(settings.BASE_DIR).parent / "data" / "conjugations_fr.json"
# The tenses that are asked, and their names in the tables.
TENSES = {
    "present": "Présent",
    "imparfait": "Imparfait",
    "passe_compose": "Passé composé",
    "futur_simple": "Futur simple",
    "conditionnel": "Conditionnel présent",
}

_PROMPT = re.compile(r"Conjugate (.+) \((.+), (.+)\)")
_USUAL_ORDER = ("j'", "je", "tu", "il/elle", "nous", "vous", "ils/elles")
# One pronoun, written two ways: "j'" before a vowel.
_OTHER_SPELLING = {"je": "j'", "j'": "je"}
# The agreement of a pronoun typed with its form; the others allow both.
_ENDINGS = {"il": ("",), "ils": ("",), "elle": ("e",), "elles": ("e",)}


@lru_cache(maxsize=1)
def tables() -> dict[str, dict]:
    """The checked tables by the verb as a prompt names it, without accents ("etre")."""
    verbs = json.loads(TABLES_PATH.read_text(encoding="utf-8"))["verbs"]
    return {strip_accents(entry["verb"]): entry for entry in verbs}


def prompt_for(verb: str, tense: str, pronoun: str) -> str:
    return f"Conjugate {verb} ({tense}, {pronoun})"


def plain_form(form: str) -> str:
    """The one form a question keeps: "êtes allé(e)(s)" is "êtes allés"."""
    return form.replace("(e)", "").replace("(s)", "s")


def _questions(language):
    return Question.objects.filter(type="conjugation", language=language)


def _place(pronoun: str) -> int:
    return _USUAL_ORDER.index(pronoun) if pronoun in _USUAL_ORDER else len(_USUAL_ORDER)


def _forms_to_ask(language: str) -> dict[str, dict[str, list[str]]]:
    """Each verb, its tenses, and the pronouns that have a question, as the bank writes
    them. A prompt of another shape cannot be checked, so it is left out. One query."""
    found: dict[str, dict[str, list[str]]] = {}
    for prompt in _questions(language).order_by("id").values_list("prompt", flat=True):
        match = _PROMPT.fullmatch(prompt)
        if match is None:
            continue
        verb, tense, pronoun = match.groups()
        pronouns = found.setdefault(verb, {}).setdefault(tense, [])
        if pronoun not in pronouns:
            pronouns.append(pronoun)
    return {
        verb: {tense: sorted(found[verb][tense], key=_place) for tense in sorted(found[verb])}
        for verb in sorted(found)
    }


def _list_key(language: str) -> str:
    return f"conjugation_forms:{language}"


def drill_list(language: str) -> dict:
    """What the drill offers. `labels` and `tense_labels` have the names to show for the
    keys that are not a name themselves: "être" for "etre", "passé composé"."""
    data = cache.get(_list_key(language))
    if data is None:
        forms = _forms_to_ask(language)
        names = {verb: tables()[verb]["verb"] for verb in forms if verb in tables()}
        tenses = sorted({tense for by_tense in forms.values() for tense in by_tense})
        tense_names = {tense: TENSES[tense].lower() for tense in tenses if tense in TENSES}
        data = {
            "verbs": list(forms),
            "tenses": tenses,
            "conjugations": forms,
            "labels": {verb: name for verb, name in names.items() if name != verb},
            "tense_labels": {tense: name for tense, name in tense_names.items() if name != tense},
        }
        # Only the seed changes the questions, and it calls forget_list().
        cache.set(_list_key(language), data, 60 * 60)
    return data


def forget_list(language: str) -> None:
    cache.delete(_list_key(language))


def find_question(language: str, verb: str, tense: str, pronoun: str) -> Question | None:
    """The question for this form; "je" finds "j'" and the other way round."""
    for spelling in (pronoun, _OTHER_SPELLING.get(pronoun)):
        if spelling is None:
            continue
        # The whole prompt: a part of it made "voir" find avoir, pouvoir and more.
        prompt = prompt_for(verb, tense, spelling)
        question = _questions(language).filter(prompt=prompt).first()
        if question is not None:
            return question
    return None


def written_form(question: Question) -> str:
    """The answer as the tables write it, with its agreement: "suis allé(e)"."""
    match = _PROMPT.fullmatch(question.prompt)
    if match:
        verb, tense, pronoun = match.groups()
        tenses = tables().get(verb, {}).get("tenses", {})
        form = tenses.get(TENSES.get(tense), {}).get(pronoun)
        if form and plain_form(form) == question.correct_answer:
            return form
    return question.correct_answer


def _without_pronoun(answer: str, question: Question) -> tuple[str | None, str]:
    """The pronoun of the question the learner typed too, if any, and the form alone."""
    match = _PROMPT.fullmatch(question.prompt)
    for one in match[3].split("/") if match else ():
        start = one if one.endswith("'") else f"{one} "
        if answer[: len(start)].lower() == start.lower():
            return one, answer[len(start) :]
    return None, answer


def _accepted(question: Question, pronoun: str | None) -> set[str]:
    """The form in each agreement the pronoun allows, and as the page writes it."""
    form = tidy(written_form(question))
    return {form} | {
        form.replace("(e)", e).replace("(s)", s)
        for e in _ENDINGS.get(pronoun, ("", "e"))
        for s in ("", "s")
    }


def is_right(question: Question, answer: str) -> bool:
    """The form alone, or with its pronoun before it ("ai" or "j'ai"), in each agreement.
    The kind of apostrophe and of space does not count; accents do."""
    answer = tidy(answer)
    given = {(None, answer), _without_pronoun(answer, question)}
    return any(
        answers_match(text, form, strictness=Strictness.EXACT)
        for pronoun, text in given
        for form in _accepted(question, pronoun)
    )
