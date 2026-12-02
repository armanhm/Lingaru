"""The prompt that asks the model to write a learner's nightly session."""

ARTICLE_CHARS = 2000

SYSTEM_PROMPT = (
    "You are a careful French teacher writing practice material for one learner. "
    "Write natural, correct French at the CEFR level you are given. "
    "Reply with a single JSON object and nothing else: no prose, no commentary."
)


def build_prompt(targets, article, level: str, vocabulary: list[tuple[str, str]]) -> str:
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
        "Each question has a kind: mcq, true_false or short.",
        "- mcq: 3 or 4 short options and `answer` equal to the correct option text.",
        "- true_false: `answer` is true or false (a JSON boolean).",
        "- short: `accept` is a list of acceptable French answers (the first is the model answer).",
        "Every question needs a `prompt` (it may be in English or French, whichever teaches best),",
        "a one-sentence `explanation`, a `point` (the target key it practises, copied exactly from",
        "the list above, or an empty string), and `about_article` (true when it is about the article).",
        "Each example sentence is natural French with an English translation and a `point` key.",
        "",
        "JSON shape:",
        '{"questions": [{"kind": "mcq", "prompt": "...", "options": ["..."], "answer": "...",'
        ' "explanation": "...", "point": "...", "about_article": false}],'
        ' "examples": [{"fr": "...", "en": "...", "point": "..."}]}',
    ]
    return "\n".join(lines)
