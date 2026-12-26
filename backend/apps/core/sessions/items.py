"""Writing a learner's session questions: one AI call, validated, with a fallback."""

import logging
import random
import re

from apps.assistant.blocks import validate_quiz_question
from apps.content.models import Question
from apps.grammar.models import GrammarDrillItem
from apps.notes.constants import course_only
from config.logging_setup import without_text
from services.llm.factory import create_llm_router
from services.llm.json_reply import json_reply_or_none

from ..lemmas import normalize_lemma
from ..models import MapPoint, Trap
from ..practice.prompts import practice_item, practice_target, valid_prompt
from ..sampling import mixed
from ..spotting import spots_drill
from ..traps import trap_item
from .prompts import SYSTEM_PROMPT, build_prompt
from .today import normalize

logger = logging.getLogger(__name__)

ITEM_COUNT = 8
EXAMPLE_COUNT = 3
MIN_VALID_ITEMS = 5
SESSION_KINDS = {"mcq", "true_false", "short"}
LEVEL_DIFFICULTY = {"A1": 1, "A2": 2, "B1": 3, "B2": 4, "C1": 5, "C2": 5}
QUESTION_SCAN_LIMIT = 5000
TRANSLATE_PREFIX = "Translate: "
ENGLISH_LEADS = ("to", "the", "a", "an")
GLOSS_SEPARATORS = re.compile(r"[/,;]")
_PARENTHESES = re.compile(r"\([^)]*\)")


def strip_english_lead(text: str) -> str:
    """ "to adopt" is "adopt", "the National Assembly" is "National Assembly"."""
    head, _, rest = text.partition(" ")
    return rest.strip() if head.lower() in ENGLISH_LEADS and rest.strip() else text


def english_variants(gloss: str) -> list[str]:
    """Every reasonable way to type an English gloss such as "to pass/adopt".

    The whole gloss, then each part split on "/", "," and ";", each without
    parenthetical notes, each with and without a leading "to", "the", "a" or "an".
    """
    gloss = gloss.strip()
    variants = [gloss]
    for part in [gloss, *GLOSS_SEPARATORS.split(gloss)]:
        for text in (part, _PARENTHESES.sub(" ", part)):
            text = " ".join(text.split())
            if not text:
                continue
            bare = strip_english_lead(text)
            variants += [text, bare, *(f"{lead} {bare}" for lead in ENGLISH_LEADS)]
    unique = {}
    for v in variants:
        unique.setdefault(normalize(v), v)
    return [v for key, v in unique.items() if key]


def has_repeated_options(options: list[str]) -> bool:
    keys = [normalize(o) for o in options]
    return len(set(keys)) != len(keys)


def _vocabulary(article) -> list[tuple[str, str]]:
    """The article's key vocabulary as (fr, en) pairs; entries may be strings or dicts."""
    if article is None:
        return []
    content = article.content_json or {}
    pairs = []
    for entry in content.get("key_vocabulary") or content.get("vocabulary") or []:
        if isinstance(entry, str):
            fr, en = entry, ""
        elif isinstance(entry, dict):
            fr = entry.get("fr") or entry.get("french") or entry.get("word") or ""
            en = entry.get("en") or entry.get("english") or ""
        else:
            continue
        if isinstance(fr, str) and fr.strip():
            pairs.append((fr.strip(), en.strip() if isinstance(en, str) else ""))
    return pairs


def _vocabulary_points(vocabulary) -> dict[str, MapPoint]:
    keys = {f"word:{normalize_lemma(fr)}" for fr, _ in vocabulary}
    return {p.key: p for p in MapPoint.objects.filter(key__in=keys)}


def _has_questions(text: str) -> bool:
    """The pool's check on a reply: it holds a JSON object with a list of questions."""
    data = json_reply_or_none(text)
    return data is not None and isinstance(data.get("questions"), list)


def _to_item(raw: dict, valid_keys: set[str], has_article: bool = True) -> dict | None:
    if raw.get("kind") not in SESSION_KINDS:
        return None
    checked = validate_quiz_question(raw)
    if checked is None:
        return None
    kind = checked["kind"]
    item = {"kind": kind, "prompt": checked["prompt"]}
    if kind == "mcq":
        if has_repeated_options(checked["options"]):
            return None
        item["options"] = checked["options"]
        item["correct"] = checked["options"][checked["correct"]]
    elif kind == "true_false":
        item["correct"] = checked["correct"]
    else:
        accept = list(dict.fromkeys(a for a in checked["accept"] if a))
        if not accept:
            return None
        item["correct"] = accept[0]
        item["accept"] = accept
    item["explanation"] = checked.get("explanation", "")
    point = raw.get("point")
    item["points"] = [point] if isinstance(point, str) and point in valid_keys else []
    about_article = raw.get("about_article") is True and has_article
    item["skill"] = "reading" if about_article else "structures"
    return item


def _number(items: list[dict]) -> list[dict]:
    """The items as a session stores them: numbered, each one's options mixed. Every
    session's items pass here, whatever wrote them, and are then kept as they are."""
    numbered = []
    for n, item in enumerate(items, 1):
        item = {"id": f"q{n}", **item}
        if item.get("options"):
            item["options"] = mixed(item["options"])
        numbered.append(item)
    return numbered


def _ai_practice(data, target, level) -> list[dict] | None:
    """The AI's writing and speaking items, only when both prompts pass valid_prompt."""
    if target is None:
        return None
    write, speak = data.get("write"), data.get("speak")
    if not (valid_prompt(write, target) and valid_prompt(speak, target)):
        return None
    return [
        practice_item("write", write.strip(), target, level),
        practice_item("speak", speak.strip(), target, level),
    ]


def write_items_with_ai(targets, article, level):
    """Ask the model for the session: (items, examples, practice or None); None when the
    reply is unusable or the call fails."""
    try:
        vocabulary = _vocabulary(article)
        target = practice_target(targets)
        prompt = build_prompt(
            targets, article, level, vocabulary, target.label_fr if target else ""
        )
        router = create_llm_router("writing", "background", check=_has_questions)
        reply = router.generate([{"role": "user", "content": prompt}], SYSTEM_PROMPT, json=True)
        data = json_reply_or_none(reply.content)
        if data is None or not isinstance(data.get("questions"), list):
            return None
        valid_keys = {t.key for t in targets} | set(_vocabulary_points(vocabulary))
        items, seen = [], set()
        for raw in data["questions"]:
            item = _to_item(raw, valid_keys, article is not None) if isinstance(raw, dict) else None
            if item is None or item["prompt"] in seen:
                continue
            seen.add(item["prompt"])
            items.append(item)
        if len(items) < MIN_VALID_ITEMS:
            return None
        examples = []
        for raw in data.get("examples") or []:
            if not isinstance(raw, dict):
                continue
            fr, en = raw.get("fr"), raw.get("en")
            if isinstance(fr, str) and fr.strip() and isinstance(en, str) and en.strip():
                point = raw.get("point")
                examples.append(
                    {
                        "fr": fr.strip(),
                        "en": en.strip(),
                        "point": point if isinstance(point, str) and point in valid_keys else "",
                    }
                )
        return (
            _number(items[:ITEM_COUNT]),
            examples[:EXAMPLE_COUNT],
            _ai_practice(data, target, level),
        )
    except Exception as exc:
        logger.error("Session question writing failed: %s", without_text(exc))
        return None


# ---------------------------------------------------------------- traps


def trap_items(targets) -> list[dict]:
    """One approved question for each active trap among the targets, in target order.

    Trap questions always come from the approved trap file, never from the AI.
    """
    ids = [t.pk for t in targets if t.kind == "trap"]
    if not ids:
        return []
    traps = {
        trap.point_id: trap
        for trap in Trap.objects.filter(point_id__in=ids, active=True).select_related("point")
    }
    return [trap_item(traps[pk], 0) for pk in ids if pk in traps]


def without_trap_words(targets) -> list[MapPoint]:
    """The targets without the word points whose word is a French wrong form of an active
    trap among them: a session never practises a trap and its lure as a word."""
    ids = [t.pk for t in targets if t.kind == "trap"]
    if not ids:
        return list(targets)
    lures = {
        normalize_lemma(pair["wrong"])
        for pairs in Trap.objects.filter(point_id__in=ids, active=True).values_list(
            "pairs", flat=True
        )
        for pair in pairs
        if pair.get("lang") == "fr"
    }
    return [t for t in targets if not (t.kind == "word" and t.key.removeprefix("word:") in lures)]


# ---------------------------------------------------------------- fallback


def _clean_options(options) -> list[str]:
    """Non-blank options, each once (compared as answers are)."""
    if not isinstance(options, list):
        return []
    unique = {}
    for o in options:
        if isinstance(o, str) and o.strip():
            unique.setdefault(normalize(o), o.strip())
    return list(unique.values())


def _grammar_items(targets):
    topic_points = {
        t.grammar_topic_id: t for t in targets if t.kind == "grammar" and t.grammar_topic_id
    }
    if not topic_points:
        return
    for drill in GrammarDrillItem.objects.filter(topic_id__in=topic_points, language="fr").order_by(
        "id"
    ):
        point = topic_points[drill.topic_id]
        options = _clean_options(drill.options)
        answer = drill.correct_answer.strip()
        item = {"kind": "short", "prompt": drill.prompt, "correct": answer, "accept": [answer]}
        if len(options) >= 2 and answer in options:
            item = {
                "kind": "mcq",
                "prompt": drill.prompt,
                "options": options,
                "correct": answer,
                "lang": "fr",
            }
        item.update(
            {"explanation": drill.explanation, "points": [point.key], "skill": "structures"}
        )
        if not spots_drill(drill):
            # The answer is not a right form in place of a wrong one: no trap spotting.
            item["spot"] = False
        yield item


def _question_item(question, points, skill="structures", lang=None):
    """A bank question as an item. `lang` names its options' language when it is known
    (a bank question may have English options, as in "What does 'chambre' mean?")."""
    answer = question.correct_answer.strip()
    if question.type == "mcq":
        wrong = [
            w for w in _clean_options(question.wrong_answers) if normalize(w) != normalize(answer)
        ]
        if not wrong:
            return None
        options = [answer, *wrong[:3]]
        random.shuffle(options)
        item = {"kind": "mcq", "prompt": question.prompt, "options": options, "correct": answer}
        if lang:
            item["lang"] = lang
    else:
        item = {"kind": "short", "prompt": question.prompt, "correct": answer, "accept": [answer]}
    return {**item, "explanation": question.explanation, "points": points, "skill": skill}


def word_forms(targets) -> dict[str, MapPoint]:
    """Each word target under the lemmas a bank question's answer may match: its key and
    its French label."""
    words = {}
    for t in targets:
        if t.kind == "word":
            for form in (t.key.removeprefix("word:"), t.label_fr):
                words.setdefault(normalize_lemma(form), t)
    return words


def bank_questions():
    """The French course questions a session or a review may ask. Not those made from a
    lesson's video: they ask about what is said there, and only the lesson shows it. Nor
    those of a quiz made from Our Notes, which nobody has checked."""
    questions = Question.objects.filter(language="fr", type__in=["mcq", "fill_blank"])
    return course_only(questions, "lesson__topic__").exclude(source="video")


def _target_word_items(targets):
    words = word_forms(targets)
    if not words:
        return
    rows = bank_questions().order_by("id").values_list("id", "correct_answer")[:QUESTION_SCAN_LIMIT]
    matched = {}
    for pk, answer in rows:
        point = words.get(normalize_lemma(answer))
        if point is not None:
            matched[pk] = point
        if len(matched) >= ITEM_COUNT:
            break
    for question in Question.objects.filter(id__in=matched).order_by("id"):
        # The answer is the French word itself, so the options are French.
        item = _question_item(question, [matched[question.id].key], lang="fr")
        if item:
            yield item


def _vocabulary_items(article):
    vocabulary = [(fr, en) for fr, en in _vocabulary(article) if en]
    points = _vocabulary_points(vocabulary)
    for fr, en in vocabulary:
        key = f"word:{normalize_lemma(fr)}"
        yield {
            "kind": "short",
            "prompt": f"{TRANSLATE_PREFIX}{fr}",
            "correct": en,
            "accept": english_variants(en),
            "explanation": "",
            "points": [key] if key in points else [],
            "skill": "reading",
        }


def _random_items(level, need):
    target = LEVEL_DIFFICULTY.get(level, 3)
    base = bank_questions()
    for queryset in (
        base.filter(difficulty__gte=target - 1, difficulty__lte=target + 1),
        base,
    ):
        ids = list(queryset.values_list("id", flat=True)[:QUESTION_SCAN_LIMIT])
        random.shuffle(ids)
        for question in Question.objects.filter(id__in=ids[: need * 3]):
            item = _question_item(question, [])
            if item:
                yield item


def fallback_items(targets, article, level) -> list[dict]:
    """Up to 8 questions: the trap targets' approved questions first, then existing content
    (drills, target-word questions, vocabulary, random)."""
    items, seen = [], set()

    def take(source):
        for item in source:
            if len(items) >= ITEM_COUNT:
                return
            if item["prompt"] in seen:
                continue
            seen.add(item["prompt"])
            items.append(item)

    take(trap_items(targets))
    take(_grammar_items(targets))
    take(_target_word_items(targets))
    take(_vocabulary_items(article))
    if len(items) < ITEM_COUNT:
        take(_random_items(level, ITEM_COUNT - len(items)))
    return _number(items)
