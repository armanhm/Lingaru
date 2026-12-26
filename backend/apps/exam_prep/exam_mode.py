"""Exam mode: drawing the short test, timing it, taking answers and closing it."""

import random
from datetime import datetime, timedelta

from django.db import transaction

from apps.core.sampling import mixed_for
from apps.exam_prep.levels import LEVEL_ORDER, attempt_weight, higher_level
from apps.exam_prep.models import ExamExercise, ExamProgress, ExamSession
from apps.exam_prep.scoring import XP_EXAM_MOCK_COMPLETE, XP_EXAM_PERFECT, score_to_cefr
from apps.gamification.constants import XPActivity

# Four texts of four questions: with fewer, a reading test often spanned three levels only.
SHORT_TEST_MAX_QUESTIONS = 16
SECONDS_PER_QUESTION = {"CE": 90, "CO": 60}
DEADLINE_GRACE_SECONDS = 5
# A writing exam's last autosave is given longer.
WRITING_GRACE_SECONDS = 10
INACTIVE_CLOSE_DAYS = 7
# What a pause or a resume reads from the locked row back onto the caller's session.
CLOCK_FIELDS = (
    "timed",
    "deadline_at",
    "paused_at",
    "paused_seconds",
    "pause_count",
    "last_activity_at",
    "completed_at",
)


def _question_count(exercise: ExamExercise) -> int:
    return len((exercise.content or {}).get("questions") or [])


def short_test_pool(section: str, language: str) -> list[ExamExercise]:
    """The exercises a short test may draw, from A1 up.

    The rows of the question bank are left out: they are kept for the full test.
    """
    exercises = ExamExercise.objects.filter(
        section=section, language=language, is_active=True, bank_id__isnull=True
    )
    return sorted(
        (e for e in exercises if e.cefr_level in LEVEL_ORDER and _question_count(e) > 0),
        key=lambda e: (LEVEL_ORDER.index(e.cefr_level), e.order, e.id),
    )


def draw_short_test(
    section: str,
    language: str,
    rng: random.Random | None = None,
    pool: list[ExamExercise] | None = None,
) -> tuple[list[ExamExercise], list[dict]]:
    """Draw whole exercises spanning the lowest to the highest available level.

    From `pool`, a part of `short_test_pool`; all of it by default.

    Each level's exercises are shuffled first (`rng`, the `random` module by
    default), so two tests rarely hold the same texts. One exercise of the
    highest level is taken first so the test always reaches the top. Then the
    other levels are visited from the bottom, one exercise per level per
    round; an exercise that would pass the cap is skipped, not a stop. At
    least one exercise is always taken. The result is ordered from A1 up,
    then in draw order within a level, and an exercise's questions are never
    split.
    """
    rng = rng if rng is not None else random
    # In a stable order, so a seeded rng always gives the same draw.
    exercises = short_test_pool(section, language) if pool is None else pool
    rank = {lvl: i for i, lvl in enumerate(LEVEL_ORDER)}

    by_level: dict[str, list[ExamExercise]] = {}
    for ex in exercises:
        by_level.setdefault(ex.cefr_level, []).append(ex)
    for level_exercises in by_level.values():
        rng.shuffle(level_exercises)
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

    picked = {ex.id: i for i, ex in enumerate(chosen)}
    chosen.sort(key=lambda e: (rank[e.cefr_level], picked[e.id]))
    drawn = [
        {"exercise_id": ex.id, "question_index": qi}
        for ex in chosen
        for qi in range(_question_count(ex))
    ]
    return chosen, drawn


def time_for(section: str, drawn: list[dict]) -> int:
    return len(drawn) * SECONDS_PER_QUESTION[section]


# What of an exercise's content the learner may see during the test, by
# section: an allowlist, so a key added later stays on the server until it is
# named here. CO's audio_url is the cached clip's, never the stored one.
SHOWN_CONTENT_KEYS = {"CE": ("text_fr",), "CO": ()}


def shown_options(
    session_id: int, exercise_id: int, question_index: int, question: dict
) -> list[str]:
    """A question's choices in the order this session shows them, everywhere it does.

    The order comes from the session and the question, so nothing is stored. Answers are
    texts, checked as texts: a session begun before the choices were mixed is safe too, its
    open question at most changes its order once, on a reload.
    """
    return mixed_for(f"{session_id}:{exercise_id}:{question_index}", question.get("options"))


def exam_payload(
    session_id: int, exercises: list[ExamExercise], drawn: list[dict], audio_urls: dict[int, str]
) -> list[dict]:
    """The exercises of an exam session as the learner may see them.

    One dict per exercise, in draw order. Only the allowed content goes out:
    the CE text, the CO clip's URL, and each drawn question's prompt and
    options. Answers, explanations, the CO transcript and the CE translation
    never leave the server. `drawn` lists which questions the session holds:
    an exercise with none drawn is left out.
    """
    wanted: dict[int, set[int]] = {}
    for d in drawn:
        wanted.setdefault(d["exercise_id"], set()).add(d["question_index"])
    out = []
    for ex in exercises:
        if ex.id not in wanted:
            continue
        source = ex.content or {}
        content = {k: source[k] for k in SHOWN_CONTENT_KEYS.get(ex.section, ()) if k in source}
        if ex.section == "CO":
            content["audio_url"] = audio_urls.get(ex.id, "")
        content["questions"] = [
            {"prompt": q.get("prompt", ""), "options": shown_options(session_id, ex.id, i, q)}
            for i, q in enumerate(source.get("questions") or [])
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


def drawn_index(session: ExamSession, exercise_id: int, question_index: int) -> int | None:
    """The question's place in the session's drawn set, or None when it was not drawn."""
    for i, d in enumerate(session.drawn):
        if d["exercise_id"] == exercise_id and d["question_index"] == question_index:
            return i
    return None


def past_deadline(session: ExamSession, now: datetime) -> bool:
    """Whether the deadline and its grace are over. False when there is no deadline."""
    grace = WRITING_GRACE_SECONDS if session.section == "EE" else DEADLINE_GRACE_SECONDS
    return session.deadline_at is not None and now > session.deadline_at + timedelta(seconds=grace)


def _copy_clock(source: ExamSession, target: ExamSession) -> None:
    for name in CLOCK_FIELDS:
        setattr(target, name, getattr(source, name))


def pause_session(session: ExamSession, now: datetime) -> str | None:
    """Stop the clock. An error code, or None; pausing a paused session changes nothing."""
    with transaction.atomic():
        locked = ExamSession.objects.select_for_update().get(pk=session.pk)
        code = None
        if locked.completed_at is not None:
            code = "completed"
        elif not locked.is_paused:
            if past_deadline(locked, now):
                code = "deadline_passed"
            else:
                locked.paused_at = now
                locked.last_activity_at = now
                locked.save(update_fields=["paused_at", "last_activity_at"])
    _copy_clock(locked, session)
    return code


def unpause_session(session: ExamSession, now: datetime) -> str | None:
    """Restart the clock, moving the deadline on by the length of the pause.

    An error code, or None; resuming a running session changes nothing.
    """
    with transaction.atomic():
        locked = ExamSession.objects.select_for_update().get(pk=session.pk)
        code = None
        if locked.completed_at is not None:
            code = "completed"
        elif locked.is_paused:
            gap = now - locked.paused_at
            # The exact length, so no pause costs the learner a fraction of a second.
            if locked.timed and locked.deadline_at:
                locked.deadline_at += gap
            locked.paused_seconds += int(gap.total_seconds())
            locked.pause_count += 1
            locked.paused_at = None
            locked.last_activity_at = now
            locked.save(
                update_fields=[
                    "deadline_at",
                    "paused_seconds",
                    "pause_count",
                    "paused_at",
                    "last_activity_at",
                ]
            )
    _copy_clock(locked, session)
    return code


def clock_state(session: ExamSession, now: datetime) -> dict:
    """The session's clock as the client shows it. A paused clock stands still."""
    at = session.paused_at or now
    remaining = None
    if session.timed and session.deadline_at:
        remaining = max(0, int((session.deadline_at - at).total_seconds()))
    elapsed = int((at - session.started_at).total_seconds()) - session.paused_seconds
    return {
        "timed": session.timed,
        "paused": session.is_paused,
        "paused_at": session.paused_at,
        "deadline_at": session.deadline_at,
        "started_at": session.started_at,
        "server_now": now,
        "pause_count": session.pause_count,
        "remaining_seconds": remaining,
        "elapsed_seconds": max(0, elapsed),
    }


def time_used_seconds(session: ExamSession) -> int:
    """Seconds spent on a completed session, pauses left out."""
    total = int((session.completed_at - session.started_at).total_seconds())
    used = max(0, total - session.paused_seconds)
    # A session closed after its deadline used the whole time, no more.
    return min(used, session.time_limit_seconds) if session.timed else used


def check_answer_allowed(
    session: ExamSession, exercise_id: int, question_index: int, answer: str, now: datetime
) -> str | None:
    """Why an answer may not be taken, as an error code, or None when it may.

    Answers are forward-only: a question before the session's position is
    refused, except a repeat of the last answered question with the same
    answer (a resent request), which the caller acknowledges without writing.
    """
    if session.is_paused:
        return "paused"
    if past_deadline(session, now):
        return "deadline_passed"
    index = drawn_index(session, exercise_id, question_index)
    if index is None:
        return "not_in_test"
    if index < session.position:
        if index == session.position - 1:
            stored = (
                session.responses.filter(exercise_id=exercise_id, question_index=question_index)
                .values_list("user_answer", flat=True)
                .first()
            )
            if stored is not None and stored == answer:
                return None
        return "behind_position"
    return None


def _drawn_exercises(session: ExamSession) -> list[ExamExercise]:
    ids = [d["exercise_id"] for d in session.drawn]
    by_id = ExamExercise.objects.in_bulk(ids)
    return [by_id[i] for i in dict.fromkeys(ids) if i in by_id]


def _drawn_rows(session: ExamSession, exercises: list[ExamExercise]):
    """(pair, exercise, question, response or None) per drawn question, in order."""
    by_id = {ex.id: ex for ex in exercises}
    responses = {(r.exercise_id, r.question_index): r for r in session.responses.all()}
    for d in session.drawn:
        ex = by_id.get(d["exercise_id"])
        if ex is None:
            continue
        questions = (ex.content or {}).get("questions") or []
        if d["question_index"] >= len(questions):
            continue
        yield (
            d,
            ex,
            questions[d["question_index"]],
            responses.get((d["exercise_id"], d["question_index"])),
        )


def review_payload(session: ExamSession, exercises: list[ExamExercise] | None = None) -> list[dict]:
    """One row per drawn question, in order, with the learner's answer and the right one."""
    if exercises is None:
        exercises = _drawn_exercises(session)
    return [
        {
            "exercise_id": d["exercise_id"],
            "question_index": d["question_index"],
            "prompt": q.get("prompt", ""),
            "options": shown_options(session.id, ex.id, d["question_index"], q),
            "user_answer": r.user_answer if r else "",
            "correct_answer": q.get("correct_answer", ""),
            "explanation": q.get("explanation", ""),
            "is_correct": bool(r and r.is_correct),
        }
        for d, ex, q, r in _drawn_rows(session, exercises)
    ]


def _documents(exercises: list[ExamExercise]) -> list[dict]:
    """Each exercise's text for the review: the CE text and translation, the CO transcript."""
    out = []
    for ex in exercises:
        content = ex.content or {}
        if ex.section == "CO":
            text_fr, text_en = content.get("passage_fr", ""), ""
        else:
            text_fr, text_en = content.get("text_fr", ""), content.get("text_en", "")
        out.append(
            {
                "exercise_id": ex.id,
                "title": ex.title,
                "section": ex.section,
                "text_fr": text_fr,
                "text_en": text_en,
            }
        )
    return out


def exam_result(session: ExamSession) -> dict:
    """The result of a completed exam session, with its review. XP is reported by Complete."""
    exercises = _drawn_exercises(session)
    score = session.score or 0
    max_score = session.max_score or 0
    return {
        "score": score,
        "max_score": max_score,
        "percentage": round(score / max_score * 100, 1) if max_score else 0.0,
        "cefr_estimate": session.cefr_level,
        "time_used_seconds": time_used_seconds(session),
        "timed": session.timed,
        "pause_count": session.pause_count,
        "review": review_payload(session, exercises),
        "documents": _documents(exercises),
        "xp_earned": 0,
    }


# What closing an exam session changes on its row, whatever the section.
CLOSE_FIELDS = (
    "completed_at",
    "closed_by_learner",
    "paused_at",
    "paused_seconds",
    "pause_count",
    "weight",
)


def lock_for_close(
    session: ExamSession,
    now: datetime,
    *,
    by_learner: bool,
    only_if_expired: bool,
    idle_before: datetime | None,
) -> ExamSession | None:
    """Lock the row and close its clock, or None when it is to stay open.

    Call inside a transaction; the caller saves `CLOSE_FIELDS` and its own.
    None when the session is already completed; with `only_if_expired`, when
    it is paused or still has time; with `idle_before` (the idle cleanup), when
    it was active since then. An open pause is folded into the pauses, and an
    idle session's time since its last activity is away time, not time used.
    """
    locked = ExamSession.objects.select_for_update().filter(pk=session.pk).first()
    if locked is None or locked.completed_at is not None:  # gone with its learner's account
        return None
    if only_if_expired and (locked.is_paused or not past_deadline(locked, now)):
        return None
    last_activity = locked.last_activity_at
    if idle_before is not None and last_activity is not None and last_activity >= idle_before:
        return None
    # Closed while paused: the open pause is not time used, and it was a pause.
    if locked.is_paused:
        locked.paused_seconds += max(0, int((now - locked.paused_at).total_seconds()))
        locked.pause_count += 1
        locked.paused_at = None
    elif idle_before is not None and last_activity is not None:
        # Left running and walked away from: the idle time is not time used.
        locked.paused_seconds += max(0, int((now - last_activity).total_seconds()))
    locked.completed_at = now
    locked.closed_by_learner = by_learner
    locked.weight = attempt_weight(locked.kind, locked.timed)
    return locked


def complete_exam(
    session: ExamSession,
    now: datetime,
    *,
    by_learner: bool = True,
    only_if_expired: bool = False,
    idle_before: datetime | None = None,
) -> dict | None:
    """Close an exam session: score it, update progress and XP, journal its mistakes.

    A writing session goes to `writing.complete_writing`, which grades its
    tasks instead; what follows is for the question sections only.
    Unanswered questions count as wrong in the score and the review, but only
    wrong answers given go to the journal. The row is locked and re-checked, so a
    session is completed once whoever calls: a second call returns None and
    records nothing. A session closed by the cleanup task (`by_learner=False`)
    still earns its XP and progress. Closing marks no day for the streak, whoever
    does it: each answer marked its own.
    `only_if_expired` and `idle_before` leave a session open as `lock_for_close`
    says, and None is returned.
    """
    if session.section == "EE":
        from apps.exam_prep.writing import complete_writing

        return complete_writing(
            session,
            now,
            by_learner=by_learner,
            only_if_expired=only_if_expired,
            idle_before=idle_before,
        )

    from apps.progress.services import record_exam_mistakes

    with transaction.atomic():
        locked = lock_for_close(
            session,
            now,
            by_learner=by_learner,
            only_if_expired=only_if_expired,
            idle_before=idle_before,
        )
        if locked is None:
            return None
        rows = list(_drawn_rows(locked, _drawn_exercises(locked)))
        answered = any(r is not None for _, _, _, r in rows)
        score = sum(1 for _, _, _, r in rows if r is not None and r.is_correct)
        max_score = len(locked.drawn)
        pct = score / max_score * 100 if max_score else 0
        locked.score = score
        locked.max_score = max_score
        locked.cefr_level = score_to_cefr(pct)
        locked.save(update_fields=[*CLOSE_FIELDS, "score", "max_score", "cefr_level"])

        # As a mock completion today: no answer at all, no XP and no progress.
        xp = 0
        if answered:
            xp = XP_EXAM_MOCK_COMPLETE + (XP_EXAM_PERFECT if pct == 100 else 0)
            record_progress(locked, pct, locked.cefr_level)

        # Only answers given and wrong: a question never reached (an abandoned
        # or timed-out test) scores as wrong but is not the learner's mistake.
        record_exam_mistakes(
            locked.user,
            locked.section,
            [
                {
                    "prompt": q.get("prompt", ""),
                    "user_answer": r.user_answer,
                    "correct_answer": q.get("correct_answer", ""),
                }
                for _, _, q, r in rows
                if r is not None and not r.is_correct
            ],
        )

    if xp:
        xp = award_exam_xp(locked, xp)

    result = exam_result(locked)
    result["xp_earned"] = xp
    return result


def record_progress(session: ExamSession, pct: float, level: str) -> None:
    """One more completed session of its section, with the best score and level so far.

    `level` is what this session showed. The estimate does not follow the best
    score: a writing task on its own may score higher than the level it can show.
    """
    progress, _ = ExamProgress.objects.get_or_create(
        user=session.user, section=session.section, language=session.language
    )
    progress.sessions_completed += 1
    if pct > progress.best_score_pct:
        progress.best_score_pct = pct
    progress.estimated_cefr_level = higher_level(progress.estimated_cefr_level, level)
    progress.save()


def award_exam_xp(session: ExamSession, xp: int) -> int:
    """Award a completed exam session's XP once; the XP given, 0 when it was already.

    award_xp and not record_activity: finishing marks no day, each answer marked its own.
    """
    from apps.gamification.services import award_xp

    _, txn, _ = award_xp(
        session.user,
        activity_type=XPActivity.EXAM.of(f"{session.section}_{session.mode}"),
        xp_amount=xp,
        source_id=f"exam_session_{session.id}",
    )
    return xp if txn is not None else 0


def close_if_expired(session: ExamSession, now: datetime, *, by_learner: bool = True) -> bool:
    """Complete an unfinished exam session whose deadline and grace have passed.

    A paused or untimed session is never closed here. Goes through
    `complete_exam`, which checks again on the locked row, so a session is closed
    once whoever calls, and not after a pause taken in the meantime.
    Returns whether this call closed it.
    """
    if not session.is_exam or session.completed_at is not None:
        return False
    if session.is_paused or not past_deadline(session, now):
        return False
    result = complete_exam(session, now, by_learner=by_learner, only_if_expired=True)
    return result is not None
