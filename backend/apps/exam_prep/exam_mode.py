"""Exam mode: drawing the short test and timing it."""

from apps.exam_prep.models import ExamExercise

SHORT_TEST_MAX_QUESTIONS = 15
SECONDS_PER_QUESTION = {"CE": 90, "CO": 60}
DEADLINE_GRACE_SECONDS = 5
LEVEL_ORDER = ["A1", "A2", "B1", "B2", "C1", "C2"]


def _question_count(exercise: ExamExercise) -> int:
    return len((exercise.content or {}).get("questions") or [])


def draw_short_test(section: str, language: str) -> tuple[list[ExamExercise], list[dict]]:
    """Draw whole exercises spanning the lowest to the highest available level.

    The highest level's first exercise is taken first so the test always
    reaches the top. Then the other levels are visited from the bottom, one
    exercise per level per round; an exercise that would pass the cap is
    skipped, not a stop. At least one exercise is always taken. The result is
    ordered from A1 up (level, order, id) and an exercise's questions are
    never split.
    """
    exercises = list(
        ExamExercise.objects.filter(section=section, language=language, is_active=True)
    )
    rank = {lvl: i for i, lvl in enumerate(LEVEL_ORDER)}
    exercises = [e for e in exercises if e.cefr_level in rank and _question_count(e) > 0]
    exercises.sort(key=lambda e: (rank[e.cefr_level], e.order, e.id))

    by_level: dict[str, list[ExamExercise]] = {}
    for ex in exercises:
        by_level.setdefault(ex.cefr_level, []).append(ex)
    levels = sorted(by_level, key=rank.__getitem__)
    if not levels:
        return [], []

    top = by_level[levels[-1]].pop(0)
    chosen = [top]
    total = _question_count(top)
    while any(by_level.values()):
        for level in levels:
            if not by_level[level]:
                continue
            ex = by_level[level].pop(0)
            count = _question_count(ex)
            if total + count > SHORT_TEST_MAX_QUESTIONS:
                continue
            chosen.append(ex)
            total += count

    chosen.sort(key=lambda e: (rank[e.cefr_level], e.order, e.id))
    drawn = [
        {"exercise_id": ex.id, "question_index": qi}
        for ex in chosen
        for qi in range(_question_count(ex))
    ]
    return chosen, drawn


def time_for(section: str, drawn: list[dict]) -> int:
    return len(drawn) * SECONDS_PER_QUESTION[section]


HIDDEN_QUESTION_KEYS = ("correct_answer", "explanation")
HIDDEN_CONTENT_KEYS = ("passage_fr", "text_en")


def exam_payload(
    exercises: list[ExamExercise], drawn: list[dict], audio_urls: dict[int, str]
) -> list[dict]:
    """The exercises of an exam session as the learner may see them.

    One dict per exercise, in draw order. Answers, explanations, the CO
    transcript and the CE translation never leave the server; questions keep
    only their prompt and options. `drawn` lists which questions the session
    holds: an exercise with none drawn is left out.
    """
    wanted: dict[int, set[int]] = {}
    for d in drawn:
        wanted.setdefault(d["exercise_id"], set()).add(d["question_index"])
    out = []
    for ex in exercises:
        if ex.id not in wanted:
            continue
        content = {
            k: v
            for k, v in (ex.content or {}).items()
            if k not in HIDDEN_CONTENT_KEYS and k not in ("questions", "audio_url")
        }
        if ex.section == "CO":
            content["audio_url"] = audio_urls.get(ex.id, "")
        content["questions"] = [
            {"prompt": q.get("prompt", ""), "options": q.get("options", [])}
            for i, q in enumerate((ex.content or {}).get("questions") or [])
            if i in wanted[ex.id]
        ]
        out.append(
            {
                "id": ex.id,
                "title": ex.title,
                "section": ex.section,
                "cefr_level": ex.cefr_level,
                "instructions_fr": ex.instructions_fr,
                "content": content,
            }
        )
    return out
