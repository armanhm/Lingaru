import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  submitExamResponse,
  completeExamSession,
  startExamSession,
  pollExamGrading,
  ExamGradingPollError,
} from "../api/examPrep";
import { generateTTS, transcribeAudio } from "../api/media";
import useVoiceRecorder from "../hooks/useVoiceRecorder";
import { useToast } from "../contexts/ToastContext";
import { Field, GLASS_FOCUS, Textarea, cx } from "../components/ui";
import { PlayIcon, PronunciationIcon } from "../components/icons";
import { Expandable, PageState } from "../components/patterns";
import { StruckAnswer } from "../components/patterns/StruckAnswer";
import {
  AnswerButtons,
  ExerciseBar,
  ExerciseCard,
  ExerciseEnd,
  ExerciseFeedback,
  useExerciseKeys,
  focusExerciseCard,
  EXERCISE_ACTION,
  EXERCISE_BODY,
  EXERCISE_PAGE,
} from "../components/patterns/exercise";
import { resolveMediaUrl } from "../lib/media";

/*
 * An exam practice session (/exam-prep/:section/:sessionId), on the Exercise
 * pattern: one step at a time. The section page starts the session and
 * leaves it in sessionStorage (exam_session_<id>); this page reads it from
 * there. In the reading (CE) and listening (CO) sections each question is a
 * step, answered with the answer buttons under the card (keys 1 to 4); in
 * writing (EE) and speaking (EO) each exercise is a step, graded on the
 * server (submitted, then polled). The end shows the score, the estimated
 * level and the XP; Again starts a new session at the same level in place.
 *
 * Leaving stops everything: the passage's sound, the microphone and the
 * grading poll; whatever settles later is dropped.
 */

const SECTIONS = ["CO", "CE", "EE", "EO"];
const CHOICE_SECTIONS = new Set(["CE", "CO"]);
const GRADE_ERRORS = new Set(["timeout", "not_found", "server", "network"]);

// The five criteria of a grade, by section, as the grader names them.
const CRITERIA = {
  EE: ["grammar", "vocabulary", "coherence", "task", "spelling"],
  EO: ["fluency", "vocabulary", "grammar", "task", "coherence"],
};

// Held aside while a button is busy (aria-disabled keeps focus on it).
const BUSY = "aria-disabled:cursor-default aria-disabled:opacity-60";

function readSession(sessionId) {
  try {
    const payload = JSON.parse(sessionStorage.getItem(`exam_session_${sessionId}`));
    return payload?.exercises?.length ? payload : null;
  } catch {
    return null;
  }
}

// One step per question (CE, CO) or per exercise (EE, EO).
function stepsOf(section, exercises) {
  if (!CHOICE_SECTIONS.has(section)) return exercises.map((exercise, exIdx) => ({ exercise, exIdx, qIdx: 0 }));
  return exercises.flatMap((exercise, exIdx) =>
    (exercise.content?.questions ?? []).map((question, qIdx, all) => ({
      exercise,
      exIdx,
      qIdx,
      question,
      count: all.length,
    })),
  );
}

const countWords = (text) => text.trim().split(/\s+/).filter(Boolean).length;

function gradeErrorText(t, err) {
  return err instanceof ExamGradingPollError && GRADE_ERRORS.has(err.code)
    ? t(`examPrep.exercise.gradeErrors.${err.code}`)
    : t("examPrep.exercise.gradeErrors.failed");
}

/*
 * Each session is one mount of ExamRound, keyed by its id: Again starts a
 * new session, stores it and moves to its address in place of the finished
 * one, so the new round starts clean. The round Again began hands focus to
 * its card once it shows (a writing round's field takes it instead).
 */
export default function ExamExercise() {
  const { section, sessionId } = useParams();
  const navigate = useNavigate();
  const [startedHere, setStartedHere] = useState(null);
  const onStarted = useCallback(
    (id) => {
      setStartedHere(String(id));
      navigate(`/exam-prep/${section}/${id}`, { replace: true });
    },
    [navigate, section],
  );
  return (
    <ExamRound
      key={sessionId}
      section={section}
      sessionId={sessionId}
      again={startedHere === sessionId}
      onStarted={onStarted}
    />
  );
}

function ExamPage({ section, done = 0, total = 0, backTo, children }) {
  const { t } = useTranslation();
  const title = SECTIONS.includes(section) ? <span lang="fr">{t(`examPrep.sections.${section}.name`)}</span> : section;
  return (
    <div className={EXERCISE_PAGE}>
      <ExerciseBar title={title} done={done} total={total} backTo={backTo} />
      <div className={EXERCISE_BODY}>{children}</div>
    </div>
  );
}

function ExamRound({ section, sessionId, again, onStarted }) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const cardId = useId();
  const promptId = useId();
  const titleId = useId();
  const [data] = useState(() => (SECTIONS.includes(section) ? readSession(sessionId) : null));
  const steps = useMemo(() => (data ? stepsOf(section, data.exercises) : []), [data, section]);
  const choice = CHOICE_SECTIONS.has(section);
  const level = data?.cefr_level;
  const sectionHref = level ? `/exam-prep/${section}?level=${level}` : `/exam-prep/${section}`;

  const [stepIdx, setStepIdx] = useState(0);
  const [answered, setAnswered] = useState(0);         // steps with a result
  const [rightCount, setRightCount] = useState(0);     // CE, CO: right answers
  const [sending, setSending] = useState(false);       // CE, CO: an answer on its way
  const [feedback, setFeedback] = useState(null);      // CE, CO: { correct, given, expected, why }
  const [answerFailed, setAnswerFailed] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [completeFailed, setCompleteFailed] = useState(false);
  const [summary, setSummary] = useState(null);
  const [starting, setStarting] = useState(false);     // Again: a new session is on its way
  const [startFailed, setStartFailed] = useState(false);

  // One answer per step, one move per step, one completion and one new
  // session, however fast the keys and clicks come.
  const answeringRef = useRef(false);
  const movedRef = useRef(-1);
  const completingRef = useRef(false);
  const startingRef = useRef(false);
  // False once the round is gone: a result that comes back after that is
  // dropped.
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // Asks the card to take focus after the next render: after an answer, a
  // Continue, the end, a Retry or a new round, each of which removes the
  // control that had focus. A writing step's field takes focus itself.
  const [cardFocus, setCardFocus] = useState(0);
  const focusCard = useCallback(() => setCardFocus((n) => n + 1), []);
  useEffect(() => {
    if (cardFocus) focusExerciseCard();
  }, [cardFocus]);

  // A round begun by Again: its button is gone, and the card is on screen.
  useEffect(() => {
    if (again && data && section !== "EE") focusExerciseCard();
  }, [again, data, section]);

  const step = steps[stepIdx];
  // The passage sounds only while its questions are on screen: once the
  // session is being saved, at the end and while Again starts, it stops.
  const between = completing || completeFailed || summary || starting || startFailed;
  const listen = usePassageAudio(section === "CO" && !between ? step?.exercise : null);
  const stepDone = answered > stepIdx;

  const choose = async (option) => {
    if (answeringRef.current || !step) return;
    answeringRef.current = true;
    setSending(true);
    setAnswerFailed(false);
    try {
      const res = await submitExamResponse(sessionId, step.exercise.id, step.qIdx, option);
      if (!aliveRef.current) return;
      const correct = Boolean(res.data?.is_correct);
      setFeedback({
        correct,
        given: option,
        expected: res.data?.correct_answer || (correct ? option : undefined),
        why: res.data?.explanation || null,
      });
      setAnswered((n) => n + 1);
      if (correct) setRightCount((n) => n + 1);
      setSending(false);
      focusCard();
    } catch {
      if (!aliveRef.current) return;
      answeringRef.current = false;
      setSending(false);
      setAnswerFailed(true);
    }
  };

  const onGraded = useCallback(() => {
    setAnswered((n) => n + 1);
    focusCard();
  }, [focusCard]);

  const complete = useCallback(async () => {
    if (completingRef.current) return;
    completingRef.current = true;
    setCompleteFailed(false);
    setCompleting(true);
    try {
      const res = await completeExamSession(sessionId);
      if (!aliveRef.current) return;
      setSummary(res.data);
      setCompleting(false);
      if (res.data?.xp_earned) showToast(t("examPrep.exercise.xpToast", { count: res.data.xp_earned }), "success");
      focusCard();
    } catch {
      if (!aliveRef.current) return;
      completingRef.current = false;
      setCompleteFailed(true);
      setCompleting(false);
      focusCard();
    }
  }, [sessionId, showToast, focusCard, t]);

  const next = useCallback(() => {
    if (!stepDone || movedRef.current === stepIdx) return;
    movedRef.current = stepIdx;
    answeringRef.current = false;
    setFeedback(null);
    setAnswerFailed(false);
    if (stepIdx + 1 < steps.length) {
      setStepIdx(stepIdx + 1);
      if (section !== "EE") focusCard();
    } else {
      complete();
    }
  }, [stepDone, stepIdx, steps.length, section, focusCard, complete]);

  // Again: a new practice session at the same section and level, as the
  // section page starts one.
  const startAgain = useCallback(async () => {
    if (startingRef.current) return;
    startingRef.current = true;
    setStartFailed(false);
    setStarting(true);
    focusCard();
    try {
      const res = await startExamSession(section, level, "practice");
      if (!aliveRef.current) return;
      sessionStorage.setItem(`exam_session_${res.data.session_id}`, JSON.stringify(res.data));
      onStarted(res.data.session_id);
    } catch {
      if (!aliveRef.current) return;
      startingRef.current = false;
      setStartFailed(true);
      setStarting(false);
      focusCard();
    }
  }, [section, level, onStarted, focusCard]);

  // While a result shows, Enter or Space goes on (Escape is the bar's, the
  // digits the answer buttons'); in the reading passage they are the
  // passage's own, so Space scrolls it.
  const keys = useMemo(() => {
    if (!stepDone) return {};
    const go = (e) => {
      if (e.target?.closest?.("[data-exam-passage]")) return;
      e.preventDefault();
      next();
    };
    return { Enter: go, " ": go };
  }, [stepDone, next]);
  useExerciseKeys({ bindings: keys });

  if (!data || steps.length === 0) {
    return (
      <ExamPage section={section} backTo={`/exam-prep/${section}`}>
        <ExerciseCard labelledBy={cardId}>
          <PageState
            kind="empty"
            on="panel"
            id={cardId}
            message={t("examPrep.exercise.expired")}
            action={
              <Link to={`/exam-prep/${section}`} className={EXERCISE_ACTION.secondary}>
                {t("examPrep.exercise.backToSection")}
              </Link>
            }
          />
        </ExerciseCard>
      </ExamPage>
    );
  }

  const page = (children) => (
    <ExamPage section={section} done={answered} total={steps.length} backTo={sectionHref}>
      {children}
    </ExamPage>
  );

  if (starting || startFailed) {
    return page(
      <ExerciseCard labelledBy={cardId}>
        {starting ? (
          <PageState kind="loading" on="panel" id={cardId} message={t("examPrep.exercise.starting")} />
        ) : (
          <PageState kind="error" on="panel" id={cardId} message={t("examPrep.exercise.againError")} onRetry={startAgain} />
        )}
      </ExerciseCard>,
    );
  }

  // The end: the score, the estimated level and the XP, then Again, Exam
  // prep and the way back to the section.
  if (summary) {
    const xp = summary.xp_earned || 0;
    return page(
      <ExerciseEnd
        summary={
          <>
            <p className="m-0 text-display font-semibold tabular-nums text-fg">
              {t("examPrep.exercise.percent", { percent: Math.round(summary.percentage || 0) })}
            </p>
            {summary.cefr_estimate && (
              <p className="m-0 mt-1 text-body text-fg">{t("examPrep.exercise.level", { level: summary.cefr_estimate })}</p>
            )}
            {xp > 0 && <p className="m-0 mt-1 text-body font-semibold text-fg">{t("examPrep.exercise.xp", { count: xp })}</p>}
          </>
        }
        onAgain={startAgain}
        backTo={sectionHref}
        backLabel={t("examPrep.exercise.backToSection")}
        action={
          <Link to="/exam-prep" className={EXERCISE_ACTION.secondary}>
            {t("examPrep.exercise.backToHub")}
          </Link>
        }
      >
        {choice && (
          <p className="m-0 text-body text-fg-2">
            {t("examPrep.exercise.questionsRight", { count: rightCount, total: steps.length })}
          </p>
        )}
      </ExerciseEnd>,
    );
  }

  if (completing || completeFailed) {
    return page(
      <ExerciseCard labelledBy={cardId}>
        {completing ? (
          <PageState kind="loading" on="panel" id={cardId} message={t("examPrep.exercise.finishing")} />
        ) : (
          <PageState kind="error" on="panel" id={cardId} message={t("examPrep.exercise.completeError")} onRetry={complete} />
        )}
      </ExerciseCard>,
    );
  }

  const { exercise } = step;
  const last = stepIdx + 1 >= steps.length;
  const continueLabel = last
    ? t("examPrep.exercise.seeResults")
    : steps[stepIdx + 1].exIdx !== step.exIdx
      ? t("examPrep.exercise.nextExercise")
      : t("examPrep.exercise.continue");
  const place = choice
    ? t("examPrep.exercise.question", { n: step.qIdx + 1, count: step.count })
    : t("examPrep.exercise.exercise", { n: step.exIdx + 1, count: data.exercises.length });
  const continueButton = (
    <div className="mt-6 text-center">
      <button type="button" onClick={next} className={EXERCISE_ACTION.primary}>
        {continueLabel}
      </button>
    </div>
  );

  return page(
    <>
      <ExerciseCard labelledBy={choice ? promptId : titleId}>
        {/* The exercise's title names a writing or speaking card, so it is
           the heading under the bar's h1 there; a question names a reading
           or listening card (its own h2), so there the title is a quiet line. */}
        <div className="m-0 flex flex-wrap items-baseline justify-center gap-x-3 text-small text-fg-2">
          {choice ? (
            <span id={titleId} lang="fr" className="font-semibold text-fg">
              {exercise.title}
            </span>
          ) : (
            <h2 id={titleId} lang="fr" className="m-0 text-small font-semibold text-fg">
              {exercise.title}
            </h2>
          )}
          <span>{t("examPrep.exercise.meta", { level: exercise.cefr_level || level, place })}</span>
        </div>

        {section === "CE" && exercise.content?.text_fr && (
          <div
            data-exam-passage=""
            role="region"
            aria-label={t("examPrep.exercise.passage")}
            tabIndex={0}
            lang="fr"
            className={cx(
              "mt-6 max-h-48 overflow-y-auto rounded-lg border border-(--glass-edge) p-4",
              "text-left text-body whitespace-pre-line break-words text-fg",
              GLASS_FOCUS,
            )}
          >
            {exercise.content.text_fr}
          </div>
        )}

        {section === "CO" && (
          <div className="mt-6 flex justify-center">
            {listen.failed ? (
              <p className="m-0 text-small text-fg-2">{t("examPrep.exercise.noAudio")}</p>
            ) : (
              <button
                type="button"
                onClick={listen.play}
                aria-disabled={listen.ready && !listen.playing ? undefined : "true"}
                className={cx(EXERCISE_ACTION.secondary, "gap-2", BUSY)}
              >
                <PlayIcon mono size={20} />
                {listen.playing
                  ? t("examPrep.exercise.playing")
                  : listen.ready
                    ? t("examPrep.exercise.listen")
                    : t("examPrep.exercise.preparing")}
              </button>
            )}
          </div>
        )}

        {choice && (
          <>
            <h2 id={promptId} lang="fr" className="m-0 mt-6 text-h3 break-words text-fg">
              {step.question.prompt}
            </h2>
            {answerFailed && (
              <p role="alert" className="m-0 mx-auto mt-4 max-w-sm text-small text-err">
                {t("examPrep.exercise.answerError")}
              </p>
            )}
            {feedback && (
              <>
                <ExerciseFeedback
                  key={stepIdx}
                  correct={feedback.correct}
                  given={feedback.given}
                  expected={feedback.expected}
                  why={feedback.why}
                  lang="fr"
                />
                {continueButton}
              </>
            )}
          </>
        )}

        {section === "EE" && (
          <WritingStep
            key={stepIdx}
            exercise={exercise}
            sessionId={sessionId}
            onGraded={onGraded}
            nextAction={continueButton}
          />
        )}
        {section === "EO" && (
          <SpeakingStep
            key={stepIdx}
            exercise={exercise}
            sessionId={sessionId}
            onGraded={onGraded}
            nextAction={continueButton}
          />
        )}
      </ExerciseCard>

      {choice && (
        // Held to the card's width, so a long option wraps.
        <div className="mx-auto w-full max-w-xl">
          <AnswerButtons
            label={t("examPrep.exercise.choices")}
            busy={sending}
            disabled={Boolean(feedback)}
            options={(step.question.options ?? []).map((option, i) => ({
              key: `${i}-${option}`,
              label: (
                <span lang="fr" className="block py-2.5">
                  {option}
                </span>
              ),
              tone: "neutral",
              onChoose: () => choose(option),
            }))}
          />
        </div>
      )}
    </>,
  );
}

/*
 * The listening passage's sound: the backend's audio_url, else the passage
 * spoken (TTS; a failure only means there is nothing to play). One sound at
 * a time, held in a ref: it stops on the next exercise and on leaving.
 */
function usePassageAudio(exercise) {
  const id = exercise?.id ?? null;
  const given = exercise?.content?.audio_url || null;
  const passage = exercise?.content?.passage_fr || "";
  const [spoken, setSpoken] = useState({ id: null, url: null, failed: false });
  const [playingId, setPlayingId] = useState(null);
  const audioRef = useRef(null);

  useEffect(() => {
    if (id === null) return undefined;
    let live = true;
    if (!given && passage) {
      generateTTS(passage)
        .then((res) => {
          if (live) setSpoken({ id, url: resolveMediaUrl(res.data?.audio_url), failed: false });
        })
        .catch(() => {
          if (live) setSpoken({ id, url: null, failed: true });
        });
    }
    return () => {
      live = false;
      audioRef.current?.pause();
      audioRef.current = null;
    };
  }, [id, given, passage]);

  const url = given ? resolveMediaUrl(given) : spoken.id === id ? spoken.url : null;
  const failed = id !== null && !given && (!passage || (spoken.id === id && !spoken.url));
  const playing = id !== null && playingId === id;

  const play = useCallback(() => {
    // The ref, not the state: a second press in the same tick plays nothing.
    if (!url || audioRef.current) return;
    const audio = new Audio(url);
    audioRef.current = audio;
    const end = () => {
      if (audioRef.current !== audio) return;
      audioRef.current = null;
      setPlayingId(null);
    };
    audio.onended = end;
    audio.onerror = end;
    setPlayingId(id);
    audio.play()?.catch?.(end);
  }, [url, id]);

  return { ready: Boolean(url), playing, failed, play };
}

// The grading request of a step: a fresh AbortController for each poll, the
// last one aborted on leaving, and whether the step is still on screen.
function useGradingRequest() {
  const aliveRef = useRef(true);
  const controllerRef = useRef(null);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      controllerRef.current?.abort();
    };
  }, []);
  const nextSignal = useCallback(() => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    return controller.signal;
  }, []);
  return { aliveRef, nextSignal };
}

// EE: the prompt, the field, the word count and Submit; then the grade.
function WritingStep({ exercise, sessionId, onGraded, nextAction }) {
  const { t } = useTranslation();
  const countId = useId();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [grading, setGrading] = useState(null);
  const busyRef = useRef(false);
  const { aliveRef, nextSignal } = useGradingRequest();
  const limit = exercise.content?.word_limit;
  const words = countWords(text);

  const submit = async () => {
    const answer = text.trim();
    if (busyRef.current || !answer) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const sent = await submitExamResponse(sessionId, exercise.id, 0, answer);
      if (!aliveRef.current) return;
      const result = await pollExamGrading(sent.data.response_id, { signal: nextSignal() });
      if (!aliveRef.current) return;
      if (result.status === "done") {
        setGrading(result.grading || {});
        onGraded();
      } else {
        setError(t("examPrep.exercise.gradeErrors.failed"));
      }
    } catch (err) {
      if (!aliveRef.current) return;
      setError(gradeErrorText(t, err));
    }
    busyRef.current = false;
    setBusy(false);
  };

  if (grading) {
    return (
      <>
        <GradingResult grading={grading} criteria={CRITERIA.EE} />
        {nextAction}
      </>
    );
  }

  return (
    <div className="mt-6 text-left">
      <Prompt exercise={exercise} />
      <Field label={t("examPrep.exercise.writeLabel")} className="mt-6">
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("examPrep.exercise.writePlaceholder")}
          rows={8}
          lang="fr"
          autoFocus
          readOnly={busy}
          aria-describedby={countId}
        />
      </Field>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p id={countId} className="m-0 text-small tabular-nums text-fg-2">
          {limit
            ? t("examPrep.exercise.wordsLimit", { count: words, limit })
            : t("examPrep.exercise.words", { count: words })}
        </p>
        <button
          type="button"
          onClick={submit}
          aria-disabled={busy || !text.trim() ? "true" : undefined}
          className={cx(EXERCISE_ACTION.primary, BUSY)}
        >
          {t("examPrep.exercise.submit")}
        </button>
      </div>
      <p role="status" className="m-0 mt-3 text-small text-fg-2">
        {busy ? t("examPrep.exercise.grading") : ""}
      </p>
      {error && (
        <p role="alert" className="m-0 mt-1 text-small text-err">
          {error}
        </p>
      )}
    </div>
  );
}

// EO: the prompt, the target duration and one button that records and
// stops; the recording is transcribed, then graded. A failure keeps the
// recording, so Retry sends it again without recording anew.
function SpeakingStep({ exercise, sessionId, onGraded, nextAction }) {
  const { t } = useTranslation();
  const { isRecording, startRecording, stopRecording } = useVoiceRecorder();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [canRetry, setCanRetry] = useState(false);
  const [result, setResult] = useState(null);
  const blobRef = useRef(null);
  const togglingRef = useRef(false);
  const gradingRef = useRef(false);
  const { aliveRef, nextSignal } = useGradingRequest();
  const seconds = exercise.content?.duration_seconds;

  const transcribeAndGrade = async (blob) => {
    if (gradingRef.current || !blob) return;
    gradingRef.current = true;
    setBusy(true);
    setProblem(null);
    setCanRetry(false);
    let stage = "transcribe";
    try {
      const heard = await transcribeAudio(blob, exercise.id);
      if (!aliveRef.current) return;
      const text = heard.data?.transcription || "";
      if (!text.trim()) {
        // A silent recording would fail again: record anew.
        blobRef.current = null;
        setProblem(t("examPrep.exercise.silent"));
      } else {
        stage = "grade";
        const sent = await submitExamResponse(sessionId, exercise.id, 0, text);
        if (!aliveRef.current) return;
        const graded = await pollExamGrading(sent.data.response_id, { signal: nextSignal() });
        if (!aliveRef.current) return;
        if (graded.status === "done") {
          blobRef.current = null;
          setResult({ grading: graded.grading || {}, transcription: text });
          onGraded();
        } else {
          setProblem(t("examPrep.exercise.gradeErrors.failed"));
          setCanRetry(true);
        }
      }
    } catch (err) {
      if (!aliveRef.current) return;
      setProblem(stage === "transcribe" ? t("examPrep.exercise.transcribeError") : gradeErrorText(t, err));
      setCanRetry(true);
    }
    gradingRef.current = false;
    setBusy(false);
  };

  const toggle = async () => {
    if (togglingRef.current || gradingRef.current) return;
    togglingRef.current = true;
    let blob = null;
    try {
      if (isRecording) {
        blob = await stopRecording();
      } else {
        setProblem(null);
        setCanRetry(false);
        await startRecording();
      }
    } catch {
      if (aliveRef.current) setProblem(t("examPrep.exercise.micDenied"));
    } finally {
      togglingRef.current = false;
    }
    if (blob && aliveRef.current) {
      blobRef.current = blob;
      await transcribeAndGrade(blob);
    }
  };

  const retry = () => {
    // Retry goes away while the recording is sent again: the card holds focus.
    focusExerciseCard();
    transcribeAndGrade(blobRef.current);
  };

  if (result) {
    return (
      <>
        <GradingResult grading={result.grading} criteria={CRITERIA.EO} transcription={result.transcription} />
        {nextAction}
      </>
    );
  }

  return (
    <div className="mt-6">
      <div className="text-left">
        <Prompt exercise={exercise} />
        {seconds > 0 && (
          <p className="m-0 mt-2 text-small text-fg-2">{t("examPrep.exercise.duration", { seconds })}</p>
        )}
      </div>
      <div className="mt-8">
        <button
          type="button"
          onClick={toggle}
          aria-disabled={busy ? "true" : undefined}
          className={cx(EXERCISE_ACTION.primary, "gap-2", BUSY)}
        >
          <PronunciationIcon mono size={20} />
          {isRecording ? t("examPrep.exercise.stop") : t("examPrep.exercise.record")}
        </button>
        <p role="status" className="m-0 mt-3 text-small text-fg-2">
          {busy ? t("examPrep.exercise.analysing") : isRecording ? t("examPrep.exercise.recording") : ""}
        </p>
        {problem && (
          <p role="alert" className="m-0 mx-auto mt-1 max-w-sm text-small text-err">
            {problem}
          </p>
        )}
        {problem && canRetry && !busy && !isRecording && (
          <div className="mt-4">
            <button type="button" onClick={retry} className={EXERCISE_ACTION.secondary}>
              {t("common.retry")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// The task of a writing or speaking exercise: French, with its English line.
function Prompt({ exercise }) {
  const { prompt_fr: french, prompt_en: english } = exercise.content ?? {};
  return (
    <>
      {french && (
        <p lang="fr" className="m-0 text-body font-semibold break-words text-fg">
          {french}
        </p>
      )}
      {english && (
        <p lang="en" className="m-0 mt-1 text-small break-words text-fg-2">
          {english}
        </p>
      )}
    </>
  );
}

// A grade from the server: the score, the five criteria, the feedback, the
// corrections and the corrected text (writing), what was heard (speaking).
function GradingResult({ grading, criteria, transcription }) {
  const { t } = useTranslation();
  const errors = Array.isArray(grading.errors) ? grading.errors : [];
  return (
    <div className="mt-6 border-t border-(--glass-edge) pt-6 text-left">
      <p className="m-0 text-center">
        <span className="block text-small text-fg-2">{t("examPrep.exercise.scoreLabel")}</span>
        <span className="text-h1 font-semibold tabular-nums text-fg">
          {t("examPrep.exercise.score", { score: grading.score ?? 0, max: grading.max_score || 20 })}
        </span>
      </p>
      <dl className="m-0 mt-4 grid auto-rows-fr grid-cols-2 gap-2 sm:grid-cols-3">
        {criteria.map((key) => (
          <div key={key} className="h-full rounded-lg border border-(--glass-edge) px-2 py-2 text-center">
            <dt className="text-small break-words text-fg-2">{t(`examPrep.exercise.criteria.${key}`)}</dt>
            <dd className="m-0 text-body font-semibold tabular-nums text-fg">
              {grading[`${key}_score`] ?? t("examPrep.exercise.notScored")}
            </dd>
          </div>
        ))}
      </dl>
      {transcription && (
        <Block title={t("examPrep.exercise.heard")}>
          <p lang="fr" className="m-0 text-body break-words text-fg">
            {transcription}
          </p>
        </Block>
      )}
      {grading.feedback_en && (
        <Block title={t("examPrep.exercise.feedback")}>
          <p lang="en" className="m-0 text-body text-fg">
            {grading.feedback_en}
          </p>
        </Block>
      )}
      {grading.pronunciation_notes && (
        <Block title={t("examPrep.exercise.pronunciation")}>
          <p lang="en" className="m-0 text-body text-fg">
            {grading.pronunciation_notes}
          </p>
        </Block>
      )}
      {grading.grammar_notes && (
        <Block title={t("examPrep.exercise.grammarNotes")}>
          <p lang="en" className="m-0 text-body text-fg">
            {grading.grammar_notes}
          </p>
        </Block>
      )}
      {errors.length > 0 && (
        <Block title={t("examPrep.exercise.corrections")}>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {errors.map((err, i) => (
              <li key={i}>
                <StruckAnswer
                  wrong={err.original}
                  right={err.corrected}
                  wrongLabel={t("exercise.feedback.given")}
                  rightLabel={t("exercise.feedback.expected")}
                  lang="fr"
                  className="m-0 text-body break-words"
                />
                {err.explanation && <p className="m-0 mt-0.5 text-small text-fg-2">{err.explanation}</p>}
              </li>
            ))}
          </ul>
        </Block>
      )}
      {grading.corrected_text && (
        <Block title={t("examPrep.exercise.correctedText")}>
          <Expandable maxHeight="8rem" moreLabel={t("examPrep.exercise.showCorrected")}>
            <p lang="fr" className="m-0 text-body whitespace-pre-line break-words text-fg">
              {grading.corrected_text}
            </p>
          </Expandable>
        </Block>
      )}
    </div>
  );
}

function Block({ title, children }) {
  return (
    <div className="mt-5">
      <h3 className="m-0 mb-1 text-small font-semibold text-fg-2">{title}</h3>
      {children}
    </div>
  );
}
