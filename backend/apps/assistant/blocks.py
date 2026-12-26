"""Structured render-block parser for assistant replies.

The assistant's plain-text reply can be enriched with a typed payload the
frontend renders as cards (audio, vocab, conjugation table, inline quiz,
expression). The LLM is asked, via the agent's system prompt, to append
a fenced ``` ```blocks <json> ``` ``` segment after the prose. We extract
the JSON, drop entries that don't pass per-type validation, and return
the surviving blocks plus the prose with the fence stripped.

This module is the *single source of truth* for the block schema; the
frontend's renderer registry (`MessageBlocks`) mirrors it. Adding a new
block type means: (1) extend `BLOCK_VALIDATORS` here, (2) add a
React renderer, (3) update one or more agent prompts to actually emit it.

Design notes
- Forward-compatible: an unknown `type` is dropped silently so older
  clients can ignore types they don't understand yet.
- Defensive: malformed JSON, missing fields, or wrong-shaped values
  cause that single block (or the whole batch) to be skipped, never
  crash the reply or leak a stack trace into the chat.
- Idempotent: if the model omits blocks (e.g. for a free-form chat
  agent), this returns ([], original_text) unchanged.
"""

from __future__ import annotations

import json
import logging
import re
import unicodedata

from apps.core.sampling import has_natural_order, mixed

logger = logging.getLogger(__name__)

# Primary fence, what we ask the agent to emit. Tolerant of whitespace
# and an optional `json` qualifier after `blocks`.
_FENCE_RE = re.compile(
    r"```\s*blocks(?:\s+json)?\s*\n(?P<json>.*?)\n?```",
    re.DOTALL | re.IGNORECASE,
)

# Fallback fence, `json`/`JSON`/no language. Models sometimes default to
# ```json regardless of the system prompt. We only treat this as a blocks
# payload if the JSON inside *also* looks like our schema (a list of
# objects with a known `type`), so unrelated JSON code samples in chat
# replies don't accidentally get eaten.
_FALLBACK_FENCE_RE = re.compile(
    r"```\s*(?:json|jsonc)?\s*\n(?P<json>[\[\{].*?)\n?```",
    re.DOTALL | re.IGNORECASE,
)

# Last-ditch fallback for models that ignore both fence forms and just dump
# a JSON array at the end of the reply. Anchored to end-of-string (with
# optional trailing whitespace) so we only eat *trailing* arrays, not ones
# used illustratively mid-reply. We further validate the parsed payload
# against the block schema before stripping it from the prose.
_BARE_TRAILING_ARRAY_RE = re.compile(
    r"(?P<json>\[[^\[\]]*(?:\{.*?\}[^\[\]]*)+\])\s*\Z",
    re.DOTALL,
)


VALID_QUIZ_KINDS = {"mcq", "multi", "true_false", "matching", "short"}


def _is_str(x) -> bool:
    return isinstance(x, str) and x.strip() != ""


def _is_list_of_str(x) -> bool:
    return isinstance(x, list) and all(_is_str(s) for s in x)


def _validate_audio(b: dict) -> dict | None:
    text = b.get("text")
    lang = b.get("lang")
    if not _is_str(text):
        return None
    out = {"type": "audio", "text": text.strip()[:400]}
    # Only a language the speech endpoint accepts; otherwise it speaks the learner's.
    if lang in ("fr", "en"):
        out["lang"] = lang
    return out


def _validate_vocab_card(b: dict) -> dict | None:
    fr, en = b.get("french"), b.get("english")
    if not (_is_str(fr) and _is_str(en)):
        return None
    out = {"type": "vocab_card", "french": fr.strip(), "english": en.strip()}
    if _is_str(b.get("pos")):
        out["pos"] = b["pos"].strip()[:24]
    if _is_str(b.get("example_fr")):
        out["example_fr"] = b["example_fr"].strip()[:240]
    return out


def _validate_expression(b: dict) -> dict | None:
    fr, en = b.get("fr"), b.get("en")
    if not (_is_str(fr) and _is_str(en)):
        return None
    out = {"type": "expression", "fr": fr.strip(), "en": en.strip()}
    if _is_str(b.get("note")):
        out["note"] = b["note"].strip()[:240]
    return out


def _validate_conjugation_table(b: dict) -> dict | None:
    verb = b.get("verb")
    tense = b.get("tense")
    rows = b.get("rows")
    if not (_is_str(verb) and _is_str(tense) and isinstance(rows, list) and rows):
        return None
    cleaned_rows = []
    for r in rows:
        if not isinstance(r, dict):
            continue
        pronoun, form = r.get("pronoun"), r.get("form")
        if _is_str(pronoun) and _is_str(form):
            cleaned_rows.append({"pronoun": pronoun.strip()[:24], "form": form.strip()[:64]})
    if not cleaned_rows:
        return None
    return {
        "type": "conjugation_table",
        "verb": verb.strip()[:48],
        "tense": tense.strip()[:48],
        "rows": cleaned_rows[:12],
    }


def _validate_quiz_question(q: dict) -> dict | None:
    kind = q.get("kind")
    prompt = q.get("prompt")
    if kind not in VALID_QUIZ_KINDS or not _is_str(prompt):
        return None
    out = {"kind": kind, "prompt": prompt.strip()[:400]}
    if _is_str(q.get("explanation")):
        out["explanation"] = q["explanation"].strip()[:400]

    # Loose alias: LLMs often say `answer` where our schema says `correct`.
    # Accept either; explicit `correct` always wins so a future model that
    # picks up the canonical name doesn't get downgraded.
    raw_correct = q.get("correct") if "correct" in q else q.get("answer")

    if kind == "mcq":
        opts = q.get("options")
        if not (_is_list_of_str(opts) and 2 <= len(opts) <= 6):
            return None
        # Strip options once and reuse for both resolution and output.
        stripped_opts = [s.strip() for s in opts]
        # `answer` may be either an int index or the option string itself
        # (e.g. "Mangions" instead of 0). Resolve strings to indices.
        if isinstance(raw_correct, str):
            try:
                correct = stripped_opts.index(raw_correct.strip())
            except ValueError:
                return None
        elif isinstance(raw_correct, int) and not isinstance(raw_correct, bool):
            correct = raw_correct
        else:
            return None
        if not (0 <= correct < len(stripped_opts)):
            return None
        out["options"] = stripped_opts
        out["correct"] = correct

    elif kind == "multi":
        opts = q.get("options")
        if not (_is_list_of_str(opts) and 2 <= len(opts) <= 6):
            return None
        # Strip options once and reuse for both resolution and output.
        stripped_opts = [s.strip() for s in opts]
        # `answer` may be a list of strings (option labels) or a list of
        # int indices. Resolve strings to their indices.
        if not (isinstance(raw_correct, list) and raw_correct):
            return None
        if all(isinstance(x, str) for x in raw_correct):
            try:
                correct = [stripped_opts.index(s.strip()) for s in raw_correct]
            except ValueError:
                return None
        elif all(
            isinstance(i, int) and not isinstance(i, bool) and 0 <= i < len(stripped_opts)
            for i in raw_correct
        ):
            correct = list(raw_correct)
        else:
            return None
        out["options"] = stripped_opts
        out["correct"] = sorted(set(correct))

    elif kind == "true_false":
        if not isinstance(raw_correct, bool):
            return None
        out["correct"] = raw_correct

    elif kind == "matching":
        pairs = q.get("pairs")
        if not (isinstance(pairs, list) and 2 <= len(pairs) <= 8):
            return None
        cleaned = []
        for p in pairs:
            if not isinstance(p, dict):
                continue
            left, right = p.get("left"), p.get("right")
            if _is_str(left) and _is_str(right):
                cleaned.append({"left": left.strip()[:80], "right": right.strip()[:80]})
        if len(cleaned) < 2:
            return None
        out["pairs"] = cleaned

    elif kind == "short":
        accept = q.get("accept")
        if not (_is_list_of_str(accept) and accept):
            return None
        out["accept"] = [s.strip() for s in accept[:8]]

    return out


validate_quiz_question = _validate_quiz_question  # public name for other apps

# Whitelist of routes the agent is allowed to deep-link to. The model
# loves to hallucinate French translations of route names ("/grammaire"
# instead of "/grammar") so we lock it down to real ones; anything else
# is dropped silently. Keep this in sync with the React Router config.
ALLOWED_ACTION_ROUTES = {
    "/dashboard",
    "/topics",
    "/discover",
    "/news",
    "/practice/dictation",
    "/practice/pronunciation",
    "/practice/conjugation",
    "/practice/srs",
    "/mini-games",
    "/grammar",
    "/exam-prep",
    "/assistant",
    "/agents",
    "/dictionary",
    "/progress",
    "/settings",
    "/documents",
}


def _validate_action(b: dict) -> dict | None:
    """Inline call-to-action button. Renders as a chip the user can tap to
    navigate (in-app only, `route` must be in ``ALLOWED_ACTION_ROUTES``).

    The agent uses this when the right answer to a request is "go to that
    feature": "show me news" → `{type: "action", route: "/news",
    label: "Ouvrir les news"}`. Distinct from `feature_widget` (which
    embeds the feature inline rather than navigating to it).
    """
    route = b.get("route")
    label = b.get("label")
    if not (_is_str(route) and _is_str(label)):
        return None
    route_clean = route.strip()
    # Internal routes only AND must be a known real route. Stops the model
    # from sending users to /grammaire (404) when they meant /grammar.
    if not route_clean.startswith("/"):
        return None
    if route_clean not in ALLOWED_ACTION_ROUTES:
        return None
    out = {
        "type": "action",
        "route": route_clean[:160],
        "label": label.strip()[:48],
    }
    if _is_str(b.get("emoji")):
        out["emoji"] = b["emoji"].strip()[:8]
    return out


# Whitelist of widget types the chat can embed inline. Adding a new widget
# means: a renderer in <MessageBlocks>, the matching backend slug here, AND
# a tested embeddable component on the frontend. We're conservative, only
# widgets that make sense in a small chat surface and don't need their own
# layout (no full-page embeds).
ALLOWED_FEATURE_WIDGETS = {
    # Bespoke (news has its own shape, minigame is a generic preview)
    "news",
    "minigame",
    # Inline practice widgets (1 round, mutate-in-place inside the chat)
    "dictation",
    "flashcard",
    "conjugation",
    "word_scramble",
    "gender_snap",
    "missing_letter",
    "speed_round",
    "match_pairs",
    "listening_challenge",
    "grammar_topic",
}


def _validate_feature_widget(b: dict) -> dict | None:
    """Embed an entire feature as a card inside the chat.

    The agent emits `{type: "feature_widget", widget: "news", config: {...}}`
    when it wants the user to act on a feature WITHOUT leaving the chat ,
    e.g. "play me a dictation" should produce the dictation card right in
    the conversation. `config` is widget-specific and passed through to
    the renderer; we only validate the wrapper here.
    """
    widget = b.get("widget")
    if widget not in ALLOWED_FEATURE_WIDGETS:
        return None
    config = b.get("config", {})
    if not isinstance(config, dict):
        config = {}
    out = {"type": "feature_widget", "widget": widget, "config": config}
    if _is_str(b.get("title")):
        out["title"] = b["title"].strip()[:80]
    return out


def _validate_quiz(b: dict) -> dict | None:
    questions = b.get("questions")
    if not (isinstance(questions, list) and questions):
        return None
    cleaned = [
        q for q in (_validate_quiz_question(q) for q in questions if isinstance(q, dict)) if q
    ]
    if not cleaned:
        return None
    return {"type": "quiz", "questions": cleaned[:10]}


# What may name an option by its place: an ordinal, "option 2", "la deux", "2)".
_NAMES_A_PLACE = re.compile(
    r"\b(?:premi(?:er|ère)|deuxième|seconde?|troisième|quatrième|cinquième|sixième|derni(?:er|ère)"
    r"|first|third|fourth|fifth|sixth|last)s?\b"
    r"|\b\d{1,2}(?:er|[èe]re|re|nde?|[èe]me|e|st|rd|th)s?\b"
    r"|\b(?:option|réponse|choix|proposition|answer|choice|number|numéro)s?\b"
    r"(?:[^.!?\n]{0,15}\b[1-6]\b|\s(?:one|two|three|four|five|six|deux|trois|quatre|cinq)\b)"
    r"|\bla (?:deux|trois|quatre|cinq|six)\b"
    r"|\b[1-6]\s?\)",
    re.IGNORECASE,
)
_LONE_LETTER = re.compile(r"(?<![^\W_])[A-Fa-f](?![^\W_])")
# "c'est", "D'abord", "a-t-il", "e.g.": part of a word, not a name.
_IN_A_WORD = re.compile(r"'[^\W\d_]|-[a-zà-ÿ]|\.\s?g\b")
# The ending in "on ajoute -e", unlike the "b" of "1-b".
_AN_ENDING = re.compile(r"(?<![^\W_])-$")
_SENTENCE_START = re.compile(r"(?:^|[.!?:;\n«\"(])\s*$")
_NEXT_WORD = re.compile(r"\s+([^\W\d_]+)")
# After an "A" that starts a sentence: "A est juste", not "A noun follows".
_SAID_OF_AN_OPTION = frozenset(
    "est était serait et ou ne n convient correspond va veut signifie "
    "is isn was wasn would and or can cannot does doesn has means fits works says".split()
)
_BEFORE_A_NAME = re.compile(
    r"\b(?:option|réponse|choix|proposition|answer|choice|letter|lettre)s?\s*:?\s*$", re.IGNORECASE
)
_CLAUSE_END = re.compile(r"\s*(?:[).,;:!?»\"']|$)")


def _may_name_an_option(text: str) -> bool:
    """Whether a text may point at an option by its letter or its place.

    Cautious on purpose: a quiz left as written does no harm, a pointer to the wrong option
    does. Only a French "a" or "à" and an English article "A" are told apart from a letter.
    """
    # Composed, so the "a" of a decomposed "à" does not stand alone.
    text = unicodedata.normalize("NFC", text).replace("\u2019", "'")
    if _NAMES_A_PLACE.search(text):
        return True
    for match in _LONE_LETTER.finditer(text):
        before, letter, after = text[: match.start()], match[0], text[match.end() :]
        if _IN_A_WORD.match(after) or _AN_ENDING.search(before):
            continue
        if letter == "a" and not (_CLAUSE_END.match(after) or _BEFORE_A_NAME.search(before)):
            continue
        if letter == "A" and _SENTENCE_START.search(before):
            word = _NEXT_WORD.match(after)
            if word and word[1].lower() not in _SAID_OF_AN_OPTION:
                continue
        return True
    return False


def _mix_question(question: dict) -> dict:
    kind = question["kind"]
    if kind not in ("mcq", "multi", "matching"):
        return question
    if _may_name_an_option(f"{question['prompt']}\n{question.get('explanation', '')}"):
        return question
    if kind == "matching":
        # The pairs stay as they are; `order` is how their right sides are listed.
        return {**question, "order": mixed(range(len(question["pairs"])))}
    options, correct = question["options"], question["correct"]
    if has_natural_order(options):
        return question
    # The old places, in their new order: `correct` holds places, so it follows them.
    places = mixed(range(len(options)))
    if kind == "mcq":
        new_correct = places.index(correct)
    else:
        new_correct = sorted(places.index(i) for i in correct)
    return {**question, "options": [options[i] for i in places], "correct": new_correct}


def mix_quizzes(blocks: list[dict], prose: str) -> list[dict]:
    """The blocks with their quizzes' options mixed, as a new list.

    The AI tends to put the right option in the same place. Call it once on a reply's
    blocks, before they are saved: the order is then kept with the message. A question
    whose options have a natural order stays as the AI wrote it, and so does one that its
    own text, or the `prose` around the quiz, may talk about by letter or place.
    """
    if _may_name_an_option(prose):
        return blocks
    return [
        {**b, "questions": [_mix_question(q) for q in b["questions"]]}
        if b.get("type") == "quiz"
        else b
        for b in blocks
    ]


BLOCK_VALIDATORS = {
    "audio": _validate_audio,
    "vocab_card": _validate_vocab_card,
    "expression": _validate_expression,
    "conjugation_table": _validate_conjugation_table,
    "quiz": _validate_quiz,
    # Phase 3: agentic-mode invocation.
    "action": _validate_action,
    "feature_widget": _validate_feature_widget,
}


# Cards only the app writes. They have no validator, so one from a model is dropped.
GRAMMAR_ROUND = "grammar_round"


def grammar_round_block(session_id: int, title: str, total: int) -> dict:
    """The card of a round of questions the grammar coach gives."""
    return {"type": GRAMMAR_ROUND, "session_id": session_id, "title": title, "total": total}


# --- the cards a reply had, as lines of text ------------------------------------

# How each block is named in its line, "[<head>: <what it holds>]"; a quiz's head also says
# how many questions it has, and a type not named here is a "card", said with the field of
# _OTHER_DETAIL when it has one. `cards_note` writes these forms and `drop_card_notes`
# reads them, so both are built from the names below.
_CARD_HEADS = {
    "audio": "audio",
    "vocab_card": "vocab card",
    "expression": "expression card",
    "conjugation_table": "conjugation table",
    "grammar_round": "grammar round",
}
_OTHER_HEAD = "card"
_OTHER_DETAIL = {"feature_widget": "widget", "action": "route"}
_QUIZ_HEAD = "quiz, {count} question{plural}"
_NOTE_LINE = re.compile(
    r"\[(?:(?:"
    + "|".join(map(re.escape, (*_CARD_HEADS.values(), _OTHER_HEAD)))
    + r")|"
    + _QUIZ_HEAD.format(count=r"\d+", plural="s?")
    + r"): .*\]"
)
MAX_NOTE_LINES = 6
MAX_NOTE_LINE_CHARS = 160


def _one_line(value) -> str:
    """A stored value on one line; "" when it is not text."""
    return " ".join(value.split()) if isinstance(value, str) else ""


def _note_parts(block: dict, kind: str) -> tuple[str, str] | None:
    """The head and body of a block's line; None when a field it needs is missing."""
    if kind == "quiz":
        questions = block.get("questions")
        if not isinstance(questions, list):
            return None
        prompts = [_one_line(q.get("prompt")) for q in questions if isinstance(q, dict)]
        prompts = [prompt for prompt in prompts if prompt]
        if not prompts:
            return None
        head = _QUIZ_HEAD.format(count=len(prompts), plural="" if len(prompts) == 1 else "s")
        return head, " / ".join(prompts)
    if kind == GRAMMAR_ROUND:
        title, total = _one_line(block.get("title")), block.get("total")
        if not title or not isinstance(total, int):
            return None
        # `score` is there once the round is over (history.py adds it).
        score = block.get("score")
        result = f"{total} questions" if score is None else f"{score} of {total} right"
        return _CARD_HEADS[kind], f"{title}, {result}"
    fields = {
        "audio": ("text",),
        "vocab_card": ("french", "english"),
        "expression": ("fr", "en"),
        "conjugation_table": ("verb", "tense"),
    }.get(kind)
    if fields is None:
        return None
    values = [_one_line(block.get(name)) for name in fields]
    if not all(values):
        return None
    if kind == "audio":
        body = values[0]
    elif kind == "conjugation_table":
        body = ", ".join(values)
    else:
        body = f"{values[0]} ({values[1]})"
    return _CARD_HEADS[kind], body


def cards_note(blocks: list[dict]) -> str:
    """One line for each card and quiz of a stored reply, "" when it had none.

    The history sent to the AI carries these lines, so the model knows what it gave: the
    cards themselves are not part of the reply's text. A stored block may be older or odd:
    one with a missing field is named by its type, and what is no block is left out.
    """
    lines = []
    for block in blocks if isinstance(blocks, list) else []:
        kind = _one_line(block.get("type")) if isinstance(block, dict) else ""
        if not kind:
            continue
        detail = _one_line(block.get(_OTHER_DETAIL.get(kind)))
        named = f"{kind}, {detail}" if detail else kind
        head, body = _note_parts(block, kind) or (_OTHER_HEAD, named)
        lines.append(f"[{head}: {body}"[: MAX_NOTE_LINE_CHARS - 1] + "]")
    return "\n".join(lines[:MAX_NOTE_LINES])


def _is_card_note(line: str) -> bool:
    return _NOTE_LINE.fullmatch(line.strip()) is not None


def has_card_note(text: str) -> bool:
    """Whether a line of ``text`` is in one of the forms of `cards_note`."""
    return any(map(_is_card_note, text.split("\n")))


def drop_card_notes(prose: str) -> str:
    """``prose`` without whole lines in the forms of `cards_note`.

    The model reads those lines in the history and may copy them into a reply, where the
    learner would see them as text.
    """
    lines = prose.split("\n")
    kept = [line for line in lines if not _is_card_note(line)]
    if len(kept) == len(lines):
        return prose
    return "\n".join(kept).strip()


def _candidates_from_payload(data) -> list | None:
    """Coerce a parsed JSON value into a list of block-candidate dicts.

    Accepts:
      - {"blocks": [...]}            -- explicit wrapper key
      - [...]                        -- bare array of blocks
      - {"type": "...", ...}         -- single block object; models often
                                        emit one block this way instead
                                        of as a one-element list

    Returns None when the shape is something else (e.g. an unrelated
    JSON object the model decided to fence)."""
    if isinstance(data, dict) and isinstance(data.get("blocks"), list):
        return data["blocks"]
    if isinstance(data, list):
        return data
    # Single bare block object: wrap it. Recognise by the presence of a
    # known `type` so unrelated JSON dicts don't get adopted.
    if isinstance(data, dict) and data.get("type") in BLOCK_VALIDATORS:
        return [data]
    return None


def _salvage_objects(payload: str) -> list[dict]:
    """When the overall JSON array is invalid, try to recover individual
    top-level objects.

    Models occasionally emit one bad object inside an otherwise-fine
    array (a missing key, a stray apostrophe). Strict ``json.loads``
    rejects the whole batch; this walker scans for balanced ``{...}``
    spans at depth 1 and parses each one independently. Bad objects
    are dropped silently, we'd rather show 7 valid conjugation tables
    and skip the broken subjonctif than render nothing.

    Only called as a fallback after a full ``json.loads`` failure.
    """
    out: list[dict] = []
    depth = 0
    start = -1
    in_string = False
    escape = False

    for i, ch in enumerate(payload):
        if in_string:
            if escape:
                escape = False
            elif ch == "\\":
                escape = True
            elif ch == '"':
                in_string = False
            continue

        if ch == '"':
            in_string = True
            continue

        if ch == "{":
            if depth == 0:
                start = i
            depth += 1
        elif ch == "}":
            if depth == 0:
                continue
            depth -= 1
            if depth == 0 and start != -1:
                snippet = payload[start : i + 1]
                start = -1
                try:
                    obj = json.loads(snippet)
                    if isinstance(obj, dict):
                        out.append(obj)
                except json.JSONDecodeError:
                    # Skip this one, keep walking.
                    continue
    return out


def _validate_candidates(candidates: list) -> list[dict]:
    cleaned = []
    for entry in candidates:
        if not isinstance(entry, dict):
            continue
        validator = BLOCK_VALIDATORS.get(entry.get("type"))
        if validator is None:
            continue
        result = validator(entry)
        if result is not None:
            cleaned.append(result)
    return cleaned[:8]


def extract_blocks(raw_text: str) -> tuple[str, list[dict]]:
    """Pull the trailing ``` ```blocks <json> ``` fence off the reply.

    Tries two strategies:

      1. Explicit ``` ```blocks ``` fence, what we ask agents to emit.
      2. Generic ``` ```json ``` fence, fallback for models that ignore
         the structured-output instruction and default to ```json. We
         only adopt the fallback if the parsed JSON actually validates
         as our block schema, so unrelated JSON snippets in chat replies
         (e.g. a code example in a conversational answer) stay visible.

    Returns ``(prose_without_fence, validated_blocks)``. If neither
    strategy yields any valid blocks, returns the original text and [].
    """
    if not raw_text:
        return "", []

    # ── Strategy 1: explicit ```blocks fence (one or many) ──────
    # Compound replies sometimes contain multiple separate ```blocks
    # fences -- e.g. "here's the news" + news widget, then "and play this"
    # + word_scramble widget. We aggregate all of them and strip every
    # fenced span from the prose so the chat bubble shows just the text.
    fence_matches = list(_FENCE_RE.finditer(raw_text))
    if fence_matches:
        all_candidates: list[dict] = []
        any_recovered = False
        for fm in fence_matches:
            payload = fm.group("json").strip()
            try:
                data = json.loads(payload)
            except json.JSONDecodeError as exc:
                # Strict parse failed; salvage individual objects so one
                # malformed entry doesn't kill the whole batch.
                salvaged = _salvage_objects(payload)
                if salvaged:
                    logger.info(
                        "blocks fence: strict parse failed (%s); salvaged %d objects",
                        exc,
                        len(salvaged),
                    )
                    all_candidates.extend(salvaged)
                    any_recovered = True
                else:
                    logger.warning("blocks fence had invalid JSON: %s", exc)
                continue
            candidates = _candidates_from_payload(data)
            if candidates is not None:
                all_candidates.extend(candidates)
                any_recovered = True

        # If we couldn't salvage anything from any fence, leave the text
        # untouched so the user at least sees what the model produced.
        if not any_recovered:
            return raw_text, []

        # Strip every fenced span from the prose.
        prose_parts: list[str] = []
        cursor = 0
        for fm in fence_matches:
            prose_parts.append(raw_text[cursor : fm.start()])
            cursor = fm.end()
        prose_parts.append(raw_text[cursor:])
        prose = "".join(prose_parts).strip()
        return prose, _validate_candidates(all_candidates)

    # ── Strategy 2: generic ```json fallback ────────────────────
    # Walk every fenced JSON-ish block in order; accept the first one
    # that validates. This way a code-tutorial reply containing several
    # JSON snippets only loses the one that's actually our schema.
    for fb in _FALLBACK_FENCE_RE.finditer(raw_text):
        payload = fb.group("json").strip()

        cleaned = []
        try:
            data = json.loads(payload)
            candidates = _candidates_from_payload(data)
            if candidates is not None:
                cleaned = _validate_candidates(candidates)
        except json.JSONDecodeError:
            # Try the per-object salvage even when strict parse fails.
            salvaged = _salvage_objects(payload)
            cleaned = _validate_candidates(salvaged) if salvaged else []

        if not cleaned:
            continue
        prose = (raw_text[: fb.start()] + raw_text[fb.end() :]).strip()
        return prose, cleaned

    # ── Strategy 3: bare trailing array ─────────────────────────
    # Some models (notably gemini-flash and groq's 70b) put the JSON
    # blocks inline in the prose with NO fence at all, just a bare
    # `[{...}]` at the end of the reply. We salvage only when the array
    # is the trailing token AND it parses to objects with a known block
    # `type`. Anchored to end-of-string so a JSON array used illustratively
    # mid-reply doesn't get eaten.
    bare = _BARE_TRAILING_ARRAY_RE.search(raw_text)
    if bare:
        payload = bare.group("json").strip()
        cleaned = []
        try:
            data = json.loads(payload)
            candidates = _candidates_from_payload(data)
            if candidates is not None:
                cleaned = _validate_candidates(candidates)
        except json.JSONDecodeError:
            salvaged = _salvage_objects(payload)
            cleaned = _validate_candidates(salvaged) if salvaged else []

        if cleaned:
            prose = raw_text[: bare.start()].strip()
            return prose, cleaned

    return raw_text, []
