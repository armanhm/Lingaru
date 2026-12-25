"""The conjugation questions of the bank: what they ask, and how a form is written.

A question is one form: "Conjugate avoir (present, j')", answered "ai".
"""

import re

from apps.content.models import Question
from apps.core.grading import Strictness, answers_match

_PROMPT = re.compile(r"Conjugate (.+) \((.+), (.+)\)")
_USUAL_ORDER = ("j'", "je", "tu", "il/elle", "nous", "vous", "ils/elles")
# One pronoun, written two ways: "j'" before a vowel.
_OTHER_SPELLING = {"je": "j'", "j'": "je"}


def _questions(language):
    return Question.objects.filter(type="conjugation", language=language)


def _place(pronoun: str) -> int:
    return _USUAL_ORDER.index(pronoun) if pronoun in _USUAL_ORDER else len(_USUAL_ORDER)


def forms_to_ask(language: str) -> dict[str, dict[str, list[str]]]:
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


def find_question(language: str, verb: str, tense: str, pronoun: str) -> Question | None:
    """The question for this form; "je" finds "j'" and the other way round."""
    for spelling in (pronoun, _OTHER_SPELLING.get(pronoun)):
        if spelling is None:
            continue
        # The whole prompt: a part of it made "voir" find avoir, pouvoir and more.
        prompt = f"Conjugate {verb} ({tense}, {spelling})"
        question = _questions(language).filter(prompt=prompt).first()
        if question is not None:
            return question
    return None


def _without_pronoun(answer: str, pronoun: str) -> str:
    text = answer.strip()
    for one in pronoun.split("/"):
        start = one if one.endswith("'") else f"{one} "
        if text[: len(start)].replace("’", "'").lower() == start.lower():
            return text[len(start) :]
    return answer


def is_right(question: Question, answer: str) -> bool:
    """The form alone, or with its pronoun before it: "ai" or "j'ai"."""
    match = _PROMPT.fullmatch(question.prompt)
    given = [answer, _without_pronoun(answer, match[3])] if match else [answer]
    return any(
        answers_match(text, question.correct_answer, strictness=Strictness.EXACT) for text in given
    )


def explanation(question: Question) -> str:
    """The stored line; the seed writes "j' ai" where French writes "j'ai"."""
    return question.explanation.replace("j' ", "j'")
