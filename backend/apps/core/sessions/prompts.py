"""The prompt that asks the model to write a learner's nightly session."""

ARTICLE_CHARS = 2000

SYSTEM_PROMPT = (
    "You are a careful French teacher writing practice material for one learner. "
    "Write natural, correct French at the CEFR level you are given. "
    "Reply with a single JSON object and nothing else: no prose, no commentary."
)

JSON_SHAPE = (
    '{"questions": ['
    '{"kind": "mcq", "prompt": "Choose the correct form: Il ___ au marché.", '
    '"options": ["va", "vont", "allez"], "answer": "va", "explanation": "...", '
    '"point": "grammar:aller", "about_article": false}, '
    '{"kind": "true_false", "prompt": "The article says the museum is closed on Monday.", '
    '"answer": true, "explanation": "...", "point": "", "about_article": true}, '
    '{"kind": "short", "prompt": "Translate: it is raining", '
    '"accept": ["il pleut", "Il pleut."], "explanation": "...", '
    '"point": "word:pleuvoir", "about_article": false}'
    '], "examples": [{"fr": "...", "en": "...", "point": "..."}], '
    '"write": "...", "speak": "..."}'
)


def build_prompt(
    targets, article, level: str, vocabulary: list[tuple[str, str]], practice_label: str = ""
) -> str:
    lines = [f"Learner level: {level} (CEFR).", ""]
    if targets:
        lines.append("Targets this learner should practise (key | French label | kind):")
        lines += [f"- {t.key} | {t.label_fr} | {t.kind}" for t in targets]
    else:
        lines.append("There are no specific targets: practise general French at this level.")
    lines.append("")
    if article is not None:
        text = ((article.content_json or {}).get("article_fr") or "")[:ARTICLE_CHARS]
        lines += ["Article (French):", f"Title: {article.title}", text, ""]
        if vocabulary:
            lines.append("Key vocabulary of the article:")
            lines += [f"- {fr}" + (f" = {en}" if en else "") for fr, en in vocabulary]
            lines.append("")
    lines += [
        "Write exactly 8 questions and 3 example sentences.",
        "Each question has a kind: mcq, true_false or short. Vary the kinds across the 8 questions.",
        "- mcq: 3 or 4 short options, exactly one of them correct, and `answer` equal to that option",
        "  text. The wrong options must be plausible, distinct from each other, and unambiguously wrong.",
        "- true_false: `answer` is a JSON boolean. The statement must be clearly true or clearly false",
        "  from the article or from standard French. One idea per statement, no double negatives,",
        "  no opinions.",
        "- short: `accept` is a list of acceptable French answers (the first is the model answer).",
        "Rules for every question:",
        "- The `prompt` must not contain the answer or hint at it.",
        "- The learner sees the article's key vocabulary list (with its English translations) and",
        "  your example sentences on the same page as the questions, so no question may be",
        "  answerable by reading that list or those examples.",
        "- Spread the 8 questions across the targets above, so each target is practised.",
        "- A question with `about_article` true must be answerable from the article text shown above.",
        "  A question with `about_article` false must not depend on the article.",
        "- Every question needs a `prompt` (English or French, whichever teaches best), a",
        "  one-sentence `explanation`, and a `point`: the target key it practises, copied exactly",
        "  from the list above, or an empty string.",
        "Each example sentence is natural French with an English translation and a `point` key.",
    ]
    if practice_label:
        lines += [
            f'Also write two practice prompts, both in French, both quoting "{practice_label}"',
            "exactly as given (same spelling) and each under 300 characters:",
            "- `write`: asks for 3 to 5 sentences about the article.",
            "- `speak`: asks for 30 to 60 seconds of speaking about the article.",
        ]
    lines += [
        "",
        "JSON shape (one example of each kind):",
        JSON_SHAPE,
    ]
    return "\n".join(lines)
