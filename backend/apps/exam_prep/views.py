import logging
from datetime import timedelta

from django.db import transaction
from django.db.models import Count, Q
from django.urls import reverse
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.core.attempts import safe_record_attempt
from apps.core.grading import Strictness, answers_match
from apps.core.skills import exam_skill
from apps.gamification.services import award_xp, safe_check_streak
from services.tts.service import find_cached_audio, find_cached_audios

from .exam_mode import (
    SECONDS_PER_QUESTION,
    SHORT_TEST_MAX_QUESTIONS,
    check_answer_allowed,
    clock_state,
    close_if_expired,
    complete_exam,
    draw_short_test,
    drawn_index,
    exam_payload,
    exam_result,
    pause_session,
    record_progress,
    time_for,
    unpause_session,
)
from .levels import attempt_weight
from .models import ExamExercise, ExamProgress, ExamResponse, ExamSession
from .practice import (
    CHOICE_SECTIONS,
    drawn_questions,
    next_exercises,
    points,
    questions_left,
    reopened_body,
)
from .scoring import XP_EXAM_MOCK_COMPLETE, XP_EXAM_PERFECT, XP_EXAM_PRACTICE, score_to_cefr
from .serializers import (
    DraftSerializer,
    ExerciseDetailSerializer,
    ExerciseListSerializer,
    RespondSerializer,
    ResponseResultSerializer,
    SessionCompleteSerializer,
    SessionHistorySerializer,
    SessionStartSerializer,
    UnblockSerializer,
)
from .training import draw_training_task, open_exam_tasks, writing_help
from .unblock import nudge
from .writing import (
    DRAFT_MAX_CHARS,
    FULL_SECONDS,
    TASK_SECONDS,
    can_regrade,
    draw_writing_test,
    is_stalled,
    queue_grading,
    save_draft,
    writing_payload,
    writing_result,
)
from .writing_bank import TASK_RANGES

logger = logging.getLogger(__name__)

EXAM_SECTIONS = ("CE", "CO", "EE")
# The practice page reads the code: the session is finished, so it shows its result.
SESSION_OVER = {"detail": "Session already completed.", "code": "session_over"}
# The writing sessions held on the server: exam mode's, and training's.
WRITING_KINDS = (*ExamSession.EXAM_KINDS, ExamSession.TRAINING)


class HubView(APIView):
    """Returns per-section progress for the exam prep hub page."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        lang = request.user.target_language
        # Four queries for the four sections: one grouped count, one progress
        # lookup, and (French only) the sessions still open and the last training
        # sent to marking.
        counts = {
            row["section"]: row
            for row in ExamExercise.objects.filter(is_active=True, language=lang)
            .order_by()
            .values("section")
            .annotate(
                practice=Count("id", filter=Q(bank_id__isnull=True)),
                # Bank tasks a writing test may draw (writing.checked_tasks).
                bank=Count("id", filter=Q(bank_id__isnull=False, checked=True)),
            )
        }
        progress_by_section = {
            p.section: p for p in ExamProgress.objects.filter(user=request.user, language=lang)
        }
        french = lang == "fr"
        now = timezone.now()
        unfinished = {}
        training = marked = None
        if french:
            # Training is not in the history, so this is the way back to its marking.
            # One closed with nothing written keeps no response: nothing to read.
            marked = (
                ExamSession.objects.filter(
                    user=request.user,
                    section="EE",
                    kind=ExamSession.TRAINING,
                    completed_at__isnull=False,
                    responses__isnull=False,
                )
                .order_by("-completed_at", "-id")
                .values_list("id", flat=True)
                .first()
            )
            # Newest first: the first session seen for a section is the one offered.
            # A paused or untimed session stays open whatever the time.
            # A training is only held for writing.
            for s in ExamSession.objects.filter(
                Q(paused_at__isnull=False) | Q(deadline_at__isnull=True) | Q(deadline_at__gt=now),
                Q(kind__in=ExamSession.EXAM_KINDS, section__in=EXAM_SECTIONS)
                | Q(kind=ExamSession.TRAINING, section="EE"),
                user=request.user,
                completed_at__isnull=True,
            ).order_by("-started_at", "-id"):
                if s.is_training:
                    training = training or s
                else:
                    unfinished.setdefault(s.section, s)
        sections = []
        for code, label in [
            ("CO", "Compréhension orale"),
            ("CE", "Compréhension écrite"),
            ("EE", "Expression écrite"),
            ("EO", "Expression orale"),
        ]:
            count = counts.get(code, {})
            exercise_count = count.get("practice", 0)
            progress = progress_by_section.get(code)
            running = unfinished.get(code)
            sections.append(
                {
                    "code": code,
                    "label": label,
                    "exercise_count": exercise_count,
                    "sessions_completed": progress.sessions_completed if progress else 0,
                    "best_score_pct": progress.best_score_pct if progress else 0,
                    "estimated_cefr": progress.estimated_cefr_level if progress else "",
                    # Writing draws from its bank, which `exercise_count` leaves out.
                    "exam_short_available": (
                        french and count.get("bank", 0) > 0
                        if code == "EE"
                        else french and code in EXAM_SECTIONS and exercise_count > 0
                    ),
                    "unfinished_exam": _unfinished_body(running, now) if running else None,
                }
            )
            if code in EXAM_SECTIONS:
                # Training uses the tasks and exercises exam mode draws from.
                sections[-1]["training_available"] = sections[-1]["exam_short_available"]
            if code == "EE":
                sections[-1]["unfinished_training"] = (
                    {"session_id": training.id} if training else None
                )
                sections[-1]["last_training"] = {"session_id": marked} if marked else None
                sections[-1]["exam_mode"] = {
                    "full_seconds": FULL_SECONDS,
                    "tasks": [
                        {"task_number": n, "word_min": low, "word_max": high, "seconds": seconds}
                        for (n, (low, high)), seconds in zip(
                            TASK_RANGES.items(), TASK_SECONDS.values(), strict=True
                        )
                    ],
                }
            elif code in EXAM_SECTIONS:
                sections[-1]["exam_mode"] = {
                    "max_questions": SHORT_TEST_MAX_QUESTIONS,
                    "seconds_per_question": SECONDS_PER_QUESTION[code],
                }
        return Response({"sections": sections})


def _unfinished_body(session, now):
    clock = clock_state(session, now)
    return {
        "session_id": session.id,
        "kind": session.kind,
        **{k: clock[k] for k in ("deadline_at", "timed", "paused", "remaining_seconds")},
    }


class ExerciseListView(APIView):
    """List exercises filtered by section and optional CEFR level, each with whether the
    learner's next session takes it."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        section = request.query_params.get("section", "")
        level = request.query_params.get("level", "")
        qs = ExamExercise.objects.filter(
            is_active=True, language=request.user.target_language, bank_id__isnull=True
        )
        if section:
            qs = qs.filter(section=section)
        if level:
            qs = qs.filter(cefr_level=level)
        exercises = list(qs.order_by("order", "cefr_level", "id"))
        taken = {ex.id for ex in next_exercises(request.user, exercises)}
        return Response(ExerciseListSerializer(exercises, many=True, context={"taken": taken}).data)


class SessionStartView(APIView):
    """Start a new exam session, returns exercises with content."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = SessionStartSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        if serializer.validated_data["kind"] in ExamSession.EXAM_KINDS:
            return self._start_exam(request, serializer.validated_data)

        section = serializer.validated_data["section"]
        training = serializer.validated_data["kind"] == ExamSession.TRAINING
        if training:
            if request.user.target_language != "fr":
                return Response({"code": "french_only"}, status=status.HTTP_403_FORBIDDEN)
            if section not in EXAM_SECTIONS:
                return Response(
                    {"code": "section_not_supported"}, status=status.HTTP_400_BAD_REQUEST
                )
            if section == "EE":
                return self._start_writing_training(
                    request.user, serializer.validated_data["task_number"]
                )

        # Practice. Training for reading and listening is the same session with a tip
        # for each question, and its own kind so that it never counts.
        level = serializer.validated_data["cefr_level"]
        mode = "practice" if training else serializer.validated_data.get("mode", "practice")

        exercises = list(
            ExamExercise.objects.filter(
                section=section,
                cefr_level=level,
                is_active=True,
                language=request.user.target_language,
                bank_id__isnull=True,
            ).order_by("order", "id")
        )
        exercises = next_exercises(request.user, exercises)

        if not exercises:
            return Response(
                {"detail": "No exercises available for this section and level."},
                status=status.HTTP_404_NOT_FOUND,
            )

        # For CO exercises, generate audio URLs
        if section == "CO":
            from services.tts.service import get_or_create_audio

            for ex in exercises:
                passage = ex.content.get("passage_fr", "")
                if passage and "audio_url" not in ex.content:
                    try:
                        clip = get_or_create_audio(passage, language=ex.language)
                        if clip and hasattr(clip, "audio_file"):
                            ex.content["audio_url"] = request.build_absolute_uri(
                                clip.audio_file.url
                            )
                    except Exception:
                        pass  # TTS failure is non-fatal

        # Calculate total time and max score
        drawn = drawn_questions(section, exercises)
        total_max = points(section, len(drawn))
        total_time = sum(ex.time_limit_seconds for ex in exercises) if mode == "mock" else 0

        session = ExamSession.objects.create(
            user=request.user,
            section=section,
            cefr_level=level,
            mode=mode,
            kind=ExamSession.TRAINING if training else "practice",
            drawn=drawn,
            timed=not training,
            time_limit_seconds=total_time,
            max_score=total_max,
            language=request.user.target_language,
        )

        return Response(
            {
                **({"kind": session.kind} if training else {}),
                "session_id": session.id,
                "section": section,
                "cefr_level": level,
                "mode": mode,
                "time_limit_seconds": total_time,
                "exercises": ExerciseDetailSerializer(
                    exercises, many=True, context={"session_id": session.id, "training": training}
                ).data,
            },
            status=status.HTTP_201_CREATED,
        )

    def _start_writing_training(self, user, task_number):
        now = timezone.now()
        # Never the task of an exam still open: training would show its help.
        held = open_exam_tasks(user, now)
        exercise = draw_training_task(user, task_number, leave_out=held)
        if exercise is None:
            if held and draw_training_task(user, task_number) is not None:
                return Response({"code": "task_in_exam"}, status=status.HTTP_409_CONFLICT)
            return Response(
                {"detail": "No exercises available for this section."},
                status=status.HTTP_404_NOT_FOUND,
            )
        # As in exam mode, a new one ends the one still open, marked as it stands. Its
        # id goes out, so the learner can still read that marking.
        replaced = None
        for stale in ExamSession.objects.filter(
            user=user, section="EE", kind=ExamSession.TRAINING, completed_at__isnull=True
        ).order_by("id"):
            result = complete_exam(stale, now, by_learner=False)
            if result is not None and any(task["text"] for task in result["tasks"]):
                replaced = stale.id
        session = ExamSession.objects.create(
            user=user,
            section="EE",
            cefr_level="",
            mode="practice",
            kind=ExamSession.TRAINING,
            drawn=[{"exercise_id": exercise.id, "question_index": 0}],
            timed=False,
            last_activity_at=now,
            max_score=20,
            language=user.target_language,
        )
        body = {**_training_body(session, [exercise]), "replaced_session_id": replaced}
        return Response(body, status=status.HTTP_201_CREATED)

    def _start_exam(self, request, data):
        # An exam draws across levels and is always a mock: mode and cefr_level are ignored.
        user = request.user
        if user.target_language != "fr":
            return Response({"code": "french_only"}, status=status.HTTP_403_FORBIDDEN)
        section, kind = data["section"], data["kind"]
        # Only writing has a full test so far.
        if section not in EXAM_SECTIONS or (kind == "exam_full" and section != "EE"):
            return Response({"code": "section_not_supported"}, status=status.HTTP_400_BAD_REQUEST)
        now = timezone.now()
        unfinished = ExamSession.objects.filter(
            user=user, kind__in=ExamSession.EXAM_KINDS, completed_at__isnull=True
        )
        for stale in unfinished.exclude(section=section):
            close_if_expired(stale, now)
        if section == "EE":
            exercises = draw_writing_test(user, kind, data.get("task_number"))
            drawn = [{"exercise_id": ex.id, "question_index": 0} for ex in exercises]
        else:
            exercises, drawn = draw_short_test(section, user.target_language)
        if not drawn:
            return Response(
                {"detail": "No exercises available for this section."},
                status=status.HTTP_404_NOT_FOUND,
            )
        audio_urls = {}
        if section == "CO":
            audio_urls = _cached_audio_urls(request, exercises)
            if audio_urls is None:
                return Response({"code": "audio_not_ready"}, status=status.HTTP_409_CONFLICT)

        # A new exam of a section replaces the unfinished one, even a paused or
        # untimed one. Only now: a Start that fails leaves the old one open.
        for stale in unfinished.filter(section=section):
            complete_exam(stale, now, by_learner=False)
        if section != "EE":
            seconds, max_score = time_for(section, drawn), len(drawn)
        else:
            seconds = FULL_SECONDS if kind == "exam_full" else TASK_SECONDS[data["task_number"]]
            # The test is marked out of 20, whatever its number of tasks.
            max_score = 20
        timed = data["timed"]
        session = ExamSession.objects.create(
            user=user,
            section=section,
            cefr_level="",
            mode="mock",
            kind=kind,
            drawn=drawn,
            position=0,
            time_limit_seconds=seconds,
            timed=timed,
            deadline_at=now + timedelta(seconds=seconds) if timed else None,
            last_activity_at=now,
            max_score=max_score,
            language=user.target_language,
        )
        return Response(_exam_body(session, exercises, audio_urls), status=status.HTTP_201_CREATED)


def _cached_audio_urls(request, exercises, strict=True):
    """exercise id -> absolute audio URL from cached clips only.

    Strict (Start): None as soon as one clip is missing. Not strict (Resume):
    exercises without a clip are left out and the others keep their URL.
    """
    urls = {}
    for ex in exercises:
        clip = find_cached_audio((ex.content or {}).get("passage_fr", ""), ex.language)
        if clip is None:
            if strict:
                return None
            continue
        urls[ex.id] = request.build_absolute_uri(clip.audio_file.url)
    return urls


def _exam_body(session, exercises, audio_urls):
    return {
        "session_id": session.id,
        "section": session.section,
        "kind": session.kind,
        **clock_state(session, timezone.now()),
        "position": session.position,
        "drawn": session.drawn,
        "exercises": (
            writing_payload(exercises)
            if session.section == "EE"
            else exam_payload(session.id, exercises, session.drawn, audio_urls)
        ),
    }


def _training_body(session, exercises):
    """A writing training as the learner may see it: the task with its help, no clock."""
    return {
        "session_id": session.id,
        "section": session.section,
        "kind": session.kind,
        "exercises": [
            {**task, "help": writing_help(task["task_number"])}
            for task in writing_payload(exercises)
        ],
    }


def _exam_session_or_error(request, session_id, *, training=False):
    """(session, None) for the learner's own exam session, else (None, error reply).

    With `training`, a writing training is taken too.
    """
    try:
        session = ExamSession.objects.get(pk=session_id, user=request.user)
    except ExamSession.DoesNotExist:
        return None, Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
    if not (session.is_exam or (training and session.is_writing_test)):
        return None, Response({"code": "not_exam"}, status=status.HTTP_400_BAD_REQUEST)
    return session, None


class SessionResumeView(APIView):
    """Rebuild an unfinished exam session, or a writing training: same body as Start
    plus the answers so far.

    A completed one answers with its result instead.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, session_id):
        session, error = _exam_session_or_error(request, session_id, training=True)
        if error:
            return error
        if close_if_expired(session, timezone.now()):
            session.refresh_from_db()
        if session.completed_at:
            # A writing exam's result says whether its tasks are still being graded.
            result = writing_result(session) if session.section == "EE" else exam_result(session)
            return Response({"completed": True, "session_id": session.id, "result": result})

        ids = [d["exercise_id"] for d in session.drawn]
        by_id = ExamExercise.objects.in_bulk(ids)
        exercises = [by_id[i] for i in dict.fromkeys(ids) if i in by_id]
        audio_urls = {}
        if session.section == "CO":
            audio_urls = _cached_audio_urls(request, exercises, strict=False)
        if session.is_training:
            body = _training_body(session, exercises)
        else:
            body = _exam_body(session, exercises, audio_urls)
        if session.section == "EE":
            body["drafts"] = {
                str(r.exercise_id): {"text": r.user_answer, "seq": r.draft_seq}
                for r in session.responses.all()
            }
        else:
            body["answers"] = {
                f"{r.exercise_id}:{r.question_index}": r.user_answer
                for r in session.responses.all()
            }
        return Response(body)


def _practice_audio_urls(request, exercises):
    """exercise id -> its recording's URL, as Start gives it. One gone from the cache is
    made again; one that cannot be made is left out."""
    from services.tts.service import get_or_create_audio

    urls, missing = {}, {}
    for ex in exercises:
        content = ex.content or {}
        if "audio_url" in content:
            urls[ex.id] = content["audio_url"]
        elif content.get("passage_fr"):
            missing[ex.id] = ex
    by_language = {}
    for ex in missing.values():
        by_language.setdefault(ex.language, []).append(ex.content["passage_fr"])
    clips = {
        (language, text): clip
        for language, texts in by_language.items()
        for text, clip in find_cached_audios(texts, language).items()
    }
    for ex in missing.values():
        text = ex.content["passage_fr"]
        clip = clips.get((ex.language, text))
        if clip is None:
            try:
                clip = get_or_create_audio(text, language=ex.language)
            except Exception as exc:
                logger.warning("No recording for a reopened session: %s", type(exc).__name__)
                continue
        urls[ex.id] = request.build_absolute_uri(clip.audio_file.url)
    return urls


class PracticeSessionView(APIView):
    """One practice session of the learner, or a reading or listening training, to open it
    again from its link.

    An open one as it was started, with what was answered; a finished one its result.
    410 for one that cannot be shown again: it was begun before practice kept its
    questions, or none of them is left. Exam mode and writing training are never served
    here: they have Resume.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, session_id):
        session = ExamSession.objects.filter(pk=session_id, user=request.user).first()
        if session is None:
            return Response(
                {"detail": "Session not found.", "code": "session_not_found"},
                status=status.HTTP_404_NOT_FOUND,
            )
        if session.is_exam or session.is_writing_test:
            return Response({"code": "not_practice"}, status=status.HTTP_400_BAD_REQUEST)
        about = _about(session)
        if session.completed_at:
            return Response(
                {
                    "completed": True,
                    "session_id": session.id,
                    **about,
                    "result": _practice_result(session),
                }
            )
        body = reopened_body(
            session, timezone.now(), lambda exercises: _practice_audio_urls(request, exercises)
        )
        if body is None:
            return _not_resumable(session)
        return Response({"completed": False, "session_id": session.id, **about, **body})


def _about(session):
    return {
        "section": session.section,
        "cefr_level": session.cefr_level,
        "mode": session.mode,
        "kind": session.kind,
    }


def _not_resumable(session):
    """No question of the session is left to show: the page offers a new one."""
    return Response({"code": "not_resumable", **_about(session)}, status=status.HTTP_410_GONE)


def _practice_result(session):
    data = SessionCompleteSerializer(session).data
    if session.is_training:
        data["cefr_estimate"] = ""
    return data


class SessionPauseView(APIView):
    """Stop an exam session's clock; the reply is the clock."""

    permission_classes = (permissions.IsAuthenticated,)
    change_clock = staticmethod(pause_session)

    def post(self, request, session_id):
        session, error = _exam_session_or_error(request, session_id)
        if error:
            return error
        code = self.change_clock(session, timezone.now())
        if code == "completed":
            return Response({"code": code}, status=status.HTTP_400_BAD_REQUEST)
        if code:
            return Response({"code": code}, status=status.HTTP_409_CONFLICT)
        return Response(clock_state(session, timezone.now()))


class SessionUnpauseView(SessionPauseView):
    """Restart a paused exam session's clock; the reply is the clock."""

    change_clock = staticmethod(unpause_session)


class SessionDraftView(APIView):
    """Autosave one task's text in a writing exam or training. The text is never logged."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, session_id):
        session, error = _exam_session_or_error(request, session_id, training=True)
        if error:
            return error
        if session.section != "EE":
            return Response({"code": "not_exam"}, status=status.HTTP_400_BAD_REQUEST)
        serializer = DraftSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        saved = save_draft(session, data["exercise_id"], data["text"], data["seq"], timezone.now())
        if saved.code in ("not_in_test", "too_long"):
            return Response({"code": saved.code}, status=status.HTTP_400_BAD_REQUEST)
        if saved.code:
            return Response({"code": saved.code}, status=status.HTTP_409_CONFLICT)
        # `stored` false: an equal or newer text is kept, this one was not.
        return Response({"saved_seq": saved.saved_seq, "stored": saved.stored})


class TrainingUnblockView(APIView):
    """ "Je bloque": two short ideas or one sentence for the learner's open writing training.

    Every request counts for the hourly limit, a failed one too. Neither the text nor
    the reply is logged.
    """

    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "training_unblock"

    def post(self, request):
        if request.user.target_language != "fr":
            return Response({"code": "french_only"}, status=status.HTTP_403_FORBIDDEN)
        serializer = UnblockSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        exercise_id = serializer.validated_data["exercise_id"]
        text = serializer.validated_data["text"]
        if len(text) > DRAFT_MAX_CHARS:
            return Response({"code": "too_long"}, status=status.HTTP_400_BAD_REQUEST)
        # Only while training on this task, and not during an exam on it, which has no help.
        training = any(
            d["exercise_id"] == exercise_id
            for drawn in ExamSession.objects.filter(
                user=request.user,
                section="EE",
                kind=ExamSession.TRAINING,
                completed_at__isnull=True,
            ).values_list("drawn", flat=True)
            for d in drawn
        )
        allowed = training and exercise_id not in open_exam_tasks(request.user, timezone.now())
        exercise = ExamExercise.objects.filter(pk=exercise_id).first() if allowed else None
        if exercise is None:
            return Response({"code": "not_in_training"}, status=status.HTTP_404_NOT_FOUND)
        try:
            return Response(nudge(exercise, text))
        except Exception as exc:
            # The type only: a message or a traceback may carry the text or the reply.
            logger.warning("Training help failed: %s", type(exc).__name__)
            return Response({"code": "unavailable"}, status=status.HTTP_503_SERVICE_UNAVAILABLE)


def _in_learner_language(session):
    """Whether the session's answers belong in the learner's statistics, which are of the
    language they learn now: a session may be opened again after they changed it."""
    return session.language == session.user.target_language


class SessionRespondView(APIView):
    """Submit an answer for one question in an exam session."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, session_id):
        try:
            session = ExamSession.objects.get(pk=session_id, user=request.user)
        except ExamSession.DoesNotExist:
            return Response({"detail": "Session not found."}, status=status.HTTP_404_NOT_FOUND)

        # A practice session is checked below, on the locked row.
        if session.completed_at and (session.is_exam or session.is_writing_test):
            return Response(
                {"detail": "Session already completed."}, status=status.HTTP_400_BAD_REQUEST
            )

        # The texts of a writing exam or training go through the draft endpoint and are
        # graded at the end.
        if session.is_writing_test:
            return Response({"code": "use_draft"}, status=status.HTTP_400_BAD_REQUEST)

        serializer = RespondSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        exercise_id = serializer.validated_data["exercise_id"]
        question_index = serializer.validated_data["question_index"]
        user_answer = serializer.validated_data["answer"]

        if session.is_exam:
            return self._respond_exam(session.pk, exercise_id, question_index, user_answer)
        # Locked, so two copies of one answer cannot both count, nor one land after Complete.
        with transaction.atomic():
            session = ExamSession.objects.select_for_update().get(pk=session.pk)
            if session.completed_at:
                return Response(SESSION_OVER, status=status.HTTP_400_BAD_REQUEST)
            return self._respond_practice(session, exercise_id, question_index, user_answer)

    def _respond_practice(self, session, exercise_id, question_index, user_answer):
        user = self.request.user
        exercises = ExamExercise.objects.filter(pk=exercise_id, bank_id__isnull=True)
        if not session.drawn:
            exercises = exercises.filter(language=user.target_language)
        exercise = exercises.first()
        if exercise is None:
            return Response({"detail": "Exercise not found."}, status=status.HTTP_404_NOT_FOUND)

        # A session that keeps its questions knows its exercises, whatever their level or
        # the learner's language now, and finds its questions if they moved.
        if session.drawn:
            belongs = any(d["exercise_id"] == exercise_id for d in session.drawn)
        else:
            belongs = exercise.cefr_level == session.cefr_level
        if exercise.section != session.section or not belongs:
            return Response(
                {"detail": "Exercise does not belong to this session's section and level."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # EE/EO exercises are a single prompt, so only index 0 is valid; this
        # keeps the total bounded by session.max_score.
        if session.drawn:
            questions = {i: q for ex, i, q in questions_left(session) if ex.id == exercise.id}
        elif session.section in CHOICE_SECTIONS:
            questions = dict(enumerate((exercise.content or {}).get("questions") or []))
        else:
            questions = {0: exercise.content}
        if question_index not in questions:
            return Response(
                {"detail": "Invalid question index."}, status=status.HTTP_400_BAD_REQUEST
            )

        given = session.responses.filter(exercise=exercise, question_index=question_index).first()
        if session.section in CHOICE_SECTIONS:
            return self._respond_choice(
                user,
                session,
                exercise,
                question_index,
                questions[question_index],
                user_answer,
                given,
            )
        return self._respond_text(user, session, exercise, user_answer, given)

    def _respond_choice(self, user, session, exercise, index, question, user_answer, given):
        """Reading and listening: checked at once.

        A question counts once per session, with its first answer: a repeat (another tab, a
        retry after a lost reply) changes nothing, and gets that answer and its verdict
        back, with `already_answered` when it is another answer.
        """
        correct_answer = question.get("correct_answer", "")
        response = given
        if given is None:
            is_correct = answers_match(user_answer, correct_answer, strictness=Strictness.EXACT)
            response = ExamResponse.objects.create(
                session=session,
                exercise=exercise,
                question_index=index,
                user_answer=user_answer,
                is_correct=is_correct,
                score=1 if is_correct else 0,
                max_score=1,
            )
            if _in_learner_language(session):
                safe_record_attempt(
                    user,
                    source="exam",
                    source_ref=f"exam_response:{response.id}",
                    skill=exam_skill(session.section),
                    is_correct=is_correct,
                    score=response.score / response.max_score,
                    prompt=question.get("prompt", ""),
                    user_answer=user_answer,
                    expected_answer=correct_answer,
                    helped=session.is_training,
                )
            safe_check_streak(user)
        return Response(
            {
                **ResponseResultSerializer(response).data,
                "answer": response.user_answer,
                "already_answered": response.user_answer != user_answer,
                "correct_answer": correct_answer,
                "explanation": question.get("explanation", ""),
            }
        )

    def _respond_text(self, user, session, exercise, user_answer, given):
        """Writing and speaking: persist the response in a "pending" state, queue the LLM
        grading as a Celery task and answer 202. The frontend polls `/grading/` on the
        response id until status leaves "pending".

        The same text again (another tab, a retry) is not marked twice, unless its marking
        failed or was lost. A new text takes the place of the last one.
        """
        now = timezone.now()
        settled = (
            given is not None
            and given.user_answer == user_answer
            and given.grading_status in (ExamResponse.GRADING_PENDING, ExamResponse.GRADING_DONE)
            # A pending row that never said when it was queued may be lost: send it again.
            and (
                given.grading_status == ExamResponse.GRADING_DONE
                or given.grading_queued_at is not None
            )
            and not is_stalled(given, session, now)
        )
        if settled:
            return self._queued(given)

        response, _ = ExamResponse.objects.update_or_create(
            session=session,
            exercise=exercise,
            question_index=0,
            defaults={"user_answer": user_answer, "is_correct": None},
        )
        # After the commit, so the worker never looks for a row that is not there yet. One
        # the queue refuses is marked failed at once and can be sent again.
        queue_grading(response)

        if _in_learner_language(session):
            safe_record_attempt(
                user,
                source="exam",
                source_ref=f"exam_response:{response.id}",
                skill=exam_skill(session.section),
                is_correct=None,
                score=None,
                prompt=exercise.content.get("prompt_fr", exercise.content.get("prompt_en", "")),
                user_answer=user_answer,
            )
        safe_check_streak(user)
        return self._queued(response)

    @staticmethod
    def _queued(response):
        return Response(
            {
                "response_id": response.id,
                "grading_status": response.grading_status,
                "poll_url": reverse("exam_prep:response-grading", args=[response.id]),
            },
            status=status.HTTP_202_ACCEPTED,
        )

    def _respond_exam(self, session_id, exercise_id, question_index, answer):
        # Forward-only and timed. The reply carries the position only: whether
        # the answer was right stays on the server until Complete, so no core
        # attempt (which keeps the expected answer) is written either.
        with transaction.atomic():
            session = ExamSession.objects.select_for_update().get(pk=session_id)
            if session.completed_at:
                return Response(
                    {"detail": "Session already completed."}, status=status.HTTP_400_BAD_REQUEST
                )
            now = timezone.now()
            code = check_answer_allowed(session, exercise_id, question_index, answer, now)
            if code:
                return Response({"code": code}, status=status.HTTP_409_CONFLICT)
            index = drawn_index(session, exercise_id, question_index)
            if index < session.position:
                # The same answer sent again: already saved.
                return Response({"position": session.position})

            try:
                exercise = ExamExercise.objects.get(pk=exercise_id)
            except ExamExercise.DoesNotExist:
                return Response({"detail": "Exercise not found."}, status=status.HTTP_404_NOT_FOUND)
            questions = (exercise.content or {}).get("questions") or []
            if question_index >= len(questions):
                return Response(
                    {"detail": "Invalid question index."}, status=status.HTTP_400_BAD_REQUEST
                )
            question = questions[question_index]
            if answer not in (question.get("options") or []):
                return Response({"code": "invalid_answer"}, status=status.HTTP_400_BAD_REQUEST)
            correct_answer = question.get("correct_answer", "")
            is_correct = answers_match(answer, correct_answer, strictness=Strictness.EXACT)
            ExamResponse.objects.update_or_create(
                session=session,
                exercise=exercise,
                question_index=question_index,
                defaults={
                    "user_answer": answer,
                    "is_correct": is_correct,
                    "score": 1 if is_correct else 0,
                    "max_score": 1,
                },
            )
            session.position = max(session.position, index + 1)
            session.last_activity_at = now
            session.save(update_fields=["position", "last_activity_at"])
            safe_check_streak(session.user)
        return Response({"position": session.position})


class ResponseGradingView(APIView):
    """Polling endpoint for async EE/EO grading.

    GET /api/exam-prep/responses/<id>/grading/

    Response shape:
      - status="pending"  → grading not done yet, poll again in ~500ms
      - status="done"     → includes `grading` (the parsed LLM payload)
      - status="failed"   → grading finished but the LLM output was unusable
      - status="not_required" → CO/CE response, grading is already in `score`
    """

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, response_id):
        try:
            response = ExamResponse.objects.select_related("session").get(
                id=response_id, session__user=request.user
            )
        except ExamResponse.DoesNotExist:
            return Response(
                {"detail": "Response not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        # An exam keeps its answers' correctness until Complete: until then the
        # poll answers as for a response that does not exist.
        if response.session.is_exam and response.session.completed_at is None:
            return Response(
                {"detail": "Response not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        payload = {
            "response_id": response.id,
            "status": response.grading_status,
            "score": response.score,
            "max_score": response.max_score,
        }
        if response.grading_status == ExamResponse.GRADING_DONE:
            import json as _json

            try:
                payload["grading"] = (
                    _json.loads(response.ai_feedback) if response.ai_feedback else {}
                )
            except _json.JSONDecodeError:
                payload["grading"] = {}
        elif response.grading_status == ExamResponse.GRADING_FAILED:
            payload["detail"] = "Grading failed. Please retry the answer."
        return Response(payload)


class ResponseRegradeView(APIView):
    """Grade again a writing exam or training task whose grading failed or stalled.

    POST /api/exam-prep/responses/<id>/regrade/: 202 once it is queued; the
    client polls Resume for the result.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, response_id):
        with transaction.atomic():
            response = (
                ExamResponse.objects.select_for_update()
                .filter(
                    id=response_id,
                    session__user=request.user,
                    session__section="EE",
                    session__kind__in=WRITING_KINDS,
                )
                .first()
            )
            if response is None:
                return Response({"detail": "Response not found."}, status=status.HTTP_404_NOT_FOUND)
            if not can_regrade(response, response.session, timezone.now()):
                return Response({"code": "not_failed"}, status=status.HTTP_400_BAD_REQUEST)
            queue_grading(response)
        return Response(
            {"grading_status": ExamResponse.GRADING_PENDING}, status=status.HTTP_202_ACCEPTED
        )


class SessionCompleteView(APIView):
    """Complete an exam session, calculate score, award XP, update progress."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, session_id):
        exam = ExamSession.objects.filter(pk=session_id, user=request.user).first()
        if exam is not None and (exam.is_exam or exam.is_writing_test):
            # Allowed after the deadline; complete_exam locks and re-checks the row.
            # A writing exam answers at once, its tasks still being graded.
            result = complete_exam(exam, timezone.now())
            if result is None:
                return Response(
                    {"detail": "Session already completed."}, status=status.HTTP_400_BAD_REQUEST
                )
            return Response(result)

        with transaction.atomic():
            try:
                session = ExamSession.objects.select_for_update().get(
                    pk=session_id, user=request.user
                )
            except ExamSession.DoesNotExist:
                return Response({"detail": "Session not found."}, status=status.HTTP_404_NOT_FOUND)

            if session.completed_at:
                return Response(SESSION_OVER, status=status.HTTP_400_BAD_REQUEST)

            responses = list(session.responses.all())
            # The most the session can score, set at its start; the sum is for old rows
            # without one.
            total_max = session.max_score or sum(r.max_score for r in responses)
            if session.drawn:
                # A question removed since the start counts neither way.
                left = {(ex.id, index) for ex, index, _ in questions_left(session)}
                if not left:
                    return _not_resumable(session)
                responses = [r for r in responses if (r.exercise_id, r.question_index) in left]
                total_max = points(session.section, len(left))
            if any(r.grading_status == ExamResponse.GRADING_PENDING for r in responses):
                return Response(
                    {"detail": "Grading is still in progress. Try again shortly."},
                    status=status.HTTP_409_CONFLICT,
                )

            total_score = min(sum(r.score for r in responses), total_max)
            session.score = total_score
            session.max_score = total_max
            session.completed_at = timezone.now()
            session.weight = attempt_weight(session.kind, session.timed)
            session.save()

            pct = (total_score / total_max) * 100 if total_max else 0
            xp = 0
            if responses and session.is_training:
                # Done with help: no level, no progress, and nothing extra for all right.
                xp = XP_EXAM_PRACTICE
            elif responses:
                xp = XP_EXAM_MOCK_COMPLETE if session.mode == "mock" else XP_EXAM_PRACTICE
                if pct == 100:
                    xp += XP_EXAM_PERFECT
                # The session's own level is the one the learner picked: the
                # estimate takes what the score shows.
                record_progress(session, pct, score_to_cefr(pct))

        if xp:
            _, txn, _ = award_xp(
                request.user,
                activity_type=f"exam_{session.section}_{session.mode}",
                xp_amount=xp,
                source_id=f"exam_session_{session.id}",
            )
            if txn is None:
                xp = 0

        return Response({**_practice_result(session), "xp_earned": xp})


class SessionHistoryView(APIView):
    """List past exam sessions for the authenticated user. Training is not one."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        section = request.query_params.get("section", "")
        qs = ExamSession.objects.filter(
            user=request.user, completed_at__isnull=False, language=request.user.target_language
        ).exclude(kind=ExamSession.TRAINING)
        if section:
            qs = qs.filter(section=section)
        return Response(SessionHistorySerializer(qs[:20], many=True).data)
