import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  submitExamResponse,
  completeExamSession,
  getExamPracticeSession,
  startExamSession,
  startExamTraining,
  pollExamGrading,
  ExamGradingPollError,
} from "../api/examPrep";
import { generateTTS, transcribeAudio } from "../api/media";
import useVoiceRecorder from "../hooks/useVoiceRecorder";
import { useReopenedSession } from "../hooks/useReopenedSession";
import { holdSession } from "../lib/heldSession";
import { useToast } from "../contexts/ToastContext";
import { Field, GLASS_FOCUS, Textarea, cx } from "../components/ui";
import { PlayIcon, PronunciationIcon } from "../components/icons";
import { PageState } from "../components/patterns";
import { CRITERIA, GradingResult } from "../components/exam/GradingResult";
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
import { frenchSpaces } from "../lib/text";

/*
 * An exam practice session (/exam-prep/:section/:sessionId), on the Exercise
 * pattern: one step at a time. The section page starts the session and
 * hands it over (lib/heldSession); any later opening of the address, a reload
 * too, reads the session from the server and goes on at the first step without
 * a result. A finished session shows its
 * result. In the reading (CE) and listening (CO) sections each question is a
 * step, answered with the answer buttons under the card (keys 1 to 4); in
 * writing (EE) and speaking (EO) each exercise is a step, graded on the
 * server (submitted, then polled). The end shows the score, the estimated
 * level and the XP; Again starts a new session at the same level in place.
 *
 * A training session (kind "training", reading and listening) is the same with a
 * tip above the choices of each question; its end shows no level, since it was
 * done with help, and Again starts another training.
 *
 * Leaving stops everything: the passage's sound, the microphone and the
 * grading poll; whatever settles later is dropped.
 */

const SECTIONS = ["CO", "CE", "EE", "EO"];
const CHOICE_SECTIONS = new Set(["CE", "CO"]);
const GRADE_ERRORS = new Set(["timeout", "not_found", "server", "network"]);

// Held aside while a button is busy (aria-disabled keeps focus on it).
const BUSY = "aria-disabled:cursor-default aria-disabled:opacity-60";

// Whether a step has its result. The server's copy of a session puts the
// `answer` on the question (CE, CO) or on the exercise (EE, EO), where a text
// may still be marked, or its marking may have failed.
const hasResult = ({ question, exercise }) =>
  question ? Boolean(question.answer) : exercise.answer?.grading_status === "done";

const pollStopped = (err) => err instanceof ExamGradingPollError && err.code === "aborted";

// Whether the session is no longer what this tab shows: finished in another tab, or the
// question, or every one of them (410), is gone. The server's copy says what there is
// to show. An answer it cannot read (`answer`) is not that: the text must stay.
const movedOn = (err) => {
  const { status, data } = err?.response ?? {};
  return [400, 404, 410].includes(status) && !data?.answer;
};
const isOver = (err) => err?.response?.data?.code === "session_over";

// One step per question (CE, CO) or per exercise (EE, EO). `qIdx` is the question's
// number on the server, which the server's copy gives (`index`): one before it may have
// been removed since the start. `n` is its place among those shown.
function stepsOf(section, exercises) {
  if (!CHOICE_SECTIONS.has(section)) return exercises.map((exercise, exIdx) => ({ exercise, exIdx, qIdx: 0, n: 1 }));
  return exercises.flatMap((exercise, exIdx) =>
    (exercise.content?.questions ?? []).map((question, i, all) => ({
      exercise,
      exIdx,
      qIdx: question.index ?? i,
      n: i + 1,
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
    <ExamSession
      key={sessionId}
      section={section}
      sessionId={sessionId}
      again={startedHere === sessionId}
      onStarted={onStarted}
    />
  );
}

// Shows the session once it is here: the one just started, or the server's.
function ExamSession({ section, sessionId, again, onStarted }) {
  const { t } = useTranslation();
  const cardId = useId();
  const { status, data, turn, reload } = useReopenedSession("exam", sessionId, getExamPracticeSession);

  // Retry goes away as it is pressed: the card holds focus until the session shows.
  useEffect(() => {
    if (turn > 0 && status !== "ready") focusExerciseCard();
  }, [turn, status]);

  // An address whose section is not the session's leads to no session.
  const here = SECTIONS.includes(section) && (!data || data.section === section);
  if (here && (status === "ready" || status === "old")) {
    return (
      <ExamRound
        key={turn}
        section={section}
        sessionId={sessionId}
        data={data}
        old={status === "old"}
        again={again || turn > 0}
        onStarted={onStarted}
        onOver={reload}
      />
    );
  }
  return (
    <ExamPage section={section} backTo={`/exam-prep/${section}`}>
      <ExerciseCard labelledBy={cardId}>
        {here && status === "loading" && (
          <PageState kind="loading" on="panel" id={cardId} message={t("examPrep.exercise.loading")} />
        )}
        {here && status === "failed" && (
          <PageState kind="error" on="panel" id={cardId} message={t("examPrep.exercise.loadError")} onRetry={reload} />
        )}
        {(!here || status === "gone") && (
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
        )}
      </ExerciseCard>
    </ExamPage>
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

/*
 * One session on screen. `data` is the start's reply or the server's copy, whose
 * steps hold their `answer` once they have one; `old` is a session the server can
 * no longer show, for which only a new start is offered.
 */
function ExamRound({ section, sessionId, data, old, again, onStarted, onOver }) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const cardId = useId();
  const promptId = useId();
  const titleId = useId();
  const finished = Boolean(data.completed);
  const steps = useMemo(() => stepsOf(section, data.exercises ?? []), [data, section]);
  const choice = CHOICE_SECTIONS.has(section);
  const level = data.cefr_level;
  const training = data.kind === "training";
  const sectionPath = training ? `/exam-prep/${section}/training` : `/exam-prep/${section}`;
  const sectionHref = level ? `${sectionPath}?level=${level}` : sectionPath;

  // Past the last step when each has its result: only the end is left to save.
  const [stepIdx, setStepIdx] = useState(data.position === null ? steps.length : (data.position ?? 0));
  const [doneIdx, setDoneIdx] = useState(-1);          // the step whose result shows
  const [answered, setAnswered] = useState(() => steps.filter(hasResult).length);
  const [rightCount, setRightCount] = useState(        // CE, CO: right answers
    () => steps.filter(({ question }) => question?.answer?.is_correct).length,
  );
  const [sending, setSending] = useState(false);       // CE, CO: an answer on its way
  const [feedback, setFeedback] = useState(null);      // CE, CO: { correct, given, repeat, expected, why }
  const [answerFailed, setAnswerFailed] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [completeFailed, setCompleteFailed] = useState(false);
  const [summary, setSummary] = useState(finished ? data.result : null);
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

  const step = steps[stepIdx];
  const nextIdx = steps.findIndex((s, i) => i > stepIdx && !hasResult(s));

  // A round begun by Again or Retry: its button is gone, and the card is on
  // screen. A writing step's field takes focus itself.
  const writesFirst = useRef(section === "EE" && Boolean(step));
  useEffect(() => {
    if (again && !writesFirst.current) focusExerciseCard();
  }, [again]);

  // The passage sounds only while its questions are on screen: once the
  // session is being saved, at the end and while Again starts, it stops.
  const between = completing || completeFailed || summary || starting || startFailed;
  const listen = usePassageAudio(section === "CO" && !between ? step?.exercise : null);
  const stepDone = doneIdx === stepIdx;

  const choose = async (option) => {
    if (answeringRef.current || !step) return;
    answeringRef.current = true;
    setSending(true);
    setAnswerFailed(false);
    try {
      const res = await submitExamResponse(sessionId, step.exercise.id, step.qIdx, option);
      if (!aliveRef.current) return;
      const correct = Boolean(res.data?.is_correct);
      const repeat = Boolean(res.data?.already_answered);
      // Answered already, in another tab say: the first answer counts, so it shows.
      const given = repeat ? res.data.answer : option;
      setFeedback({
        correct,
        repeat,
        given,
        expected: res.data?.correct_answer || (correct ? given : undefined),
        why: res.data?.explanation || null,
      });
      setAnswered((n) => n + 1);
      setDoneIdx(stepIdx);
      if (correct) setRightCount((n) => n + 1);
      setSending(false);
      focusCard();
    } catch (err) {
      if (!aliveRef.current) return;
      if (movedOn(err)) {
        onOver();
        return;
      }
      answeringRef.current = false;
      setSending(false);
      setAnswerFailed(true);
    }
  };

  const onGraded = useCallback(() => {
    setAnswered((n) => n + 1);
    setDoneIdx(stepIdx);
    focusCard();
  }, [stepIdx, focusCard]);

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
    } catch (err) {
      if (!aliveRef.current) return;
      if (movedOn(err)) {
        onOver();
        return;
      }
      completingRef.current = false;
      setCompleteFailed(true);
      setCompleting(false);
      focusCard();
    }
  }, [sessionId, showToast, focusCard, onOver, t]);

  const next = useCallback(() => {
    if (!stepDone || movedRef.current === stepIdx) return;
    movedRef.current = stepIdx;
    answeringRef.current = false;
    setFeedback(null);
    setAnswerFailed(false);
    if (nextIdx >= 0) {
      setStepIdx(nextIdx);
      if (section !== "EE") focusCard();
    } else {
      complete();
    }
  }, [stepDone, stepIdx, nextIdx, section, focusCard, complete]);

  // Again: a new practice session at the same section and level, as the
  // section page starts one.
  const startAgain = useCallback(async () => {
    if (startingRef.current) return;
    startingRef.current = true;
    setStartFailed(false);
    setStarting(true);
    focusCard();
    try {
      const res = await (training
        ? startExamTraining(section, { level })
        : startExamSession(section, level, "practice"));
      if (!aliveRef.current) return;
      holdSession("exam", res.data);
      onStarted(res.data.session_id);
    } catch {
      if (!aliveRef.current) return;
      startingRef.current = false;
      setStartFailed(true);
      setStarting(false);
      focusCard();
    }
  }, [section, level, training, onStarted, focusCard]);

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

  // At the end the counts are the result's: a finished session comes without its
  // steps, and a question removed since is in neither.
  const total = summary?.max_score && choice ? summary.max_score : steps.length;
  const page = (children) => (
    <ExamPage section={section} done={summary ? total : answered} total={total} backTo={sectionHref}>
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
            {training && <p className="m-0 mt-1 text-body text-fg">{t("examTraining.notCounted")}</p>}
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
            {t("examPrep.exercise.questionsRight", { count: summary.score ?? rightCount, total })}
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

  // Nothing left to answer: a session that cannot be shown again, or one whose
  // every step has its result and whose end was not saved yet.
  if (!step) {
    return page(
      <ExerciseCard labelledBy={cardId}>
        <PageState
          kind="empty"
          on="panel"
          id={cardId}
          message={old ? t("examPrep.exercise.old") : t("examPrep.exercise.allAnswered")}
          action={
            <button type="button" onClick={old ? startAgain : complete} className={EXERCISE_ACTION.primary}>
              {old ? t("examPrep.exercise.startNew") : t("examPrep.exercise.seeResults")}
            </button>
          }
        />
      </ExerciseCard>,
    );
  }

  const { exercise } = step;
  const continueLabel = nextIdx < 0
    ? t("examPrep.exercise.seeResults")
    : steps[nextIdx].exIdx !== step.exIdx
      ? t("examPrep.exercise.nextExercise")
      : t("examPrep.exercise.continue");
  const place = choice
    ? t("examPrep.exercise.question", { n: step.n, count: step.count })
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
              {frenchSpaces(exercise.title, "fr")}
            </span>
          ) : (
            <h2 id={titleId} lang="fr" className="m-0 text-small font-semibold text-fg">
              {frenchSpaces(exercise.title, "fr")}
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
            {frenchSpaces(exercise.content.text_fr, "fr")}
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
                    ? t(training && listen.heard ? "examTraining.questions.listenAgain" : "examPrep.exercise.listen")
                    : t("examPrep.exercise.preparing")}
              </button>
            )}
          </div>
        )}

        {choice && (
          <>
            <h2 id={promptId} lang="fr" className="m-0 mt-6 text-h3 break-words text-fg">
              {frenchSpaces(step.question.prompt, "fr")}
            </h2>
            {training && step.question.tip && <QuestionTip tip={step.question.tip} />}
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
                  given={frenchSpaces(feedback.given, "fr")}
                  repeat={feedback.repeat}
                  expected={frenchSpaces(feedback.expected, "fr")}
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
            onOver={onOver}
            nextAction={continueButton}
          />
        )}
        {section === "EO" && (
          <SpeakingStep
            key={stepIdx}
            exercise={exercise}
            sessionId={sessionId}
            onGraded={onGraded}
            onOver={onOver}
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
                  {frenchSpaces(option, "fr")}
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

// Training: how to look for the answer to this type of question.
function QuestionTip({ tip }) {
  const { t, i18n } = useTranslation();
  return (
    <p className="m-0 mx-auto mt-4 max-w-md rounded-lg border border-(--glass-edge) px-4 py-3 text-left text-small text-fg-2">
      <span className="font-semibold text-fg">{t("examTraining.questions.tip")}</span>{" "}
      {tip[i18n.language.startsWith("fr") ? "fr" : "en"]}
    </p>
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
  const [heardId, setHeardId] = useState(null);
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
    setHeardId(id);
    audio.play()?.catch?.(end);
  }, [url, id]);

  return { ready: Boolean(url), playing, heard: id !== null && heardId === id, failed, play };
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

// Takes up a marking that was on its way when the session was opened again.
function useAwaitedGrade(responseId, follow, busyRef) {
  const followRef = useRef(follow);
  useEffect(() => {
    if (responseId === null) return undefined;
    followRef.current();
    return () => {
      // The poll stops with the step: mounted anew, it may start again.
      busyRef.current = false;
    };
  }, [responseId, busyRef]);
}

/*
 * In place of a writing or speaking step whose exercise was removed since the start:
 * the text, which no one can mark now, to read and to copy. Only Continue leaves it
 * behind. The line takes focus, which reads it out, so it is no live region.
 */
function RemovedStep({ text, label, onContinue }) {
  const { t } = useTranslation();
  const lineRef = useRef(null);
  const [copy, setCopy] = useState(null); // copied | copyFailed
  useEffect(() => lineRef.current?.focus(), []);

  const onCopy = async () => {
    setCopy(null);
    try {
      await navigator.clipboard.writeText(text);
      setCopy("copied");
    } catch {
      setCopy("copyFailed");
    }
  };

  return (
    <div className="mt-6 text-left">
      <p ref={lineRef} tabIndex={-1} className="m-0 text-body text-fg focus:outline-hidden">
        {t("examPrep.exercise.removed")}
      </p>
      <Field label={label} className="mt-6">
        <Textarea value={text} rows={8} lang="fr" readOnly />
      </Field>
      <p role="status" className="m-0 mt-3 text-small text-fg-2">
        {copy && t(`examTraining.versions.${copy}`)}
      </p>
      <div className="mt-3 flex flex-wrap justify-end gap-3">
        <button type="button" onClick={onCopy} className={EXERCISE_ACTION.secondary}>
          {t("examTraining.versions.copy")}
        </button>
        <button type="button" onClick={onContinue} className={EXERCISE_ACTION.primary}>
          {t("examPrep.exercise.continue")}
        </button>
      </div>
    </div>
  );
}

// EE: the prompt, the field, the word count and Submit; then the grade. A text
// already sent (a session opened again) is in the field: its marking is
// awaited, or, when that failed, it can be sent again.
function WritingStep({ exercise, sessionId, onGraded, onOver, nextAction }) {
  const { t } = useTranslation();
  const countId = useId();
  const sent = exercise.answer;
  const waitingFor = sent?.grading_status === "pending" ? sent.response_id : null;
  const [text, setText] = useState(sent?.answer ?? "");
  const [busy, setBusy] = useState(waitingFor !== null);
  const [error, setError] = useState(sent?.grading_status === "failed" ? t("examPrep.exercise.gradeErrors.failed") : null);
  const [grading, setGrading] = useState(null);
  const [removed, setRemoved] = useState(false);     // the exercise is gone: nothing to send to
  const busyRef = useRef(false);
  const { aliveRef, nextSignal } = useGradingRequest();
  const limit = exercise.content?.word_limit;
  const words = countWords(text);

  // Sends the text, or takes up the one the server has (`responseId`), and
  // waits for its grade.
  const grade = async (answer, responseId = null) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const id = responseId ?? (await submitExamResponse(sessionId, exercise.id, 0, answer)).data.response_id;
      if (!aliveRef.current) return;
      const result = await pollExamGrading(id, { signal: nextSignal() });
      if (!aliveRef.current) return;
      if (result.status === "done") {
        setGrading(result.grading || {});
        onGraded();
      } else {
        setError(t("examPrep.exercise.gradeErrors.failed"));
      }
    } catch (err) {
      if (!aliveRef.current || pollStopped(err)) return;
      if (movedOn(err)) {
        if (isOver(err)) onOver();
        else setRemoved(true);
        return;
      }
      setError(gradeErrorText(t, err));
    }
    busyRef.current = false;
    setBusy(false);
  };

  const submit = () => {
    const answer = text.trim();
    if (answer) grade(answer);
  };

  useAwaitedGrade(waitingFor, () => grade(null, waitingFor), busyRef);

  if (removed) return <RemovedStep text={text} label={t("examPrep.exercise.writeLabel")} onContinue={onOver} />;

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
// recording, so Retry sends it again without recording anew. After the session
// was opened again only the transcript is left: Retry sends that.
function SpeakingStep({ exercise, sessionId, onGraded, onOver, nextAction }) {
  const { t } = useTranslation();
  const { isRecording, startRecording, stopRecording } = useVoiceRecorder();
  const sent = exercise.answer;
  const waitingFor = sent?.grading_status === "pending" ? sent.response_id : null;
  const failedBefore = sent?.grading_status === "failed";
  const [busy, setBusy] = useState(waitingFor !== null);
  const [problem, setProblem] = useState(failedBefore ? t("examPrep.exercise.gradeErrors.failed") : null);
  const [canRetry, setCanRetry] = useState(failedBefore);
  const [result, setResult] = useState(null);
  const [unsent, setUnsent] = useState(null);        // the transcript of a removed exercise
  const blobRef = useRef(null);
  const togglingRef = useRef(false);
  const gradingRef = useRef(false);
  const { aliveRef, nextSignal } = useGradingRequest();
  const seconds = exercise.content?.duration_seconds;

  // One recording or transcript at a time. `heard` is a transcript the server
  // has already, `responseId` its marking under way.
  const grade = async ({ blob = null, heard = null, responseId = null }) => {
    if (gradingRef.current) return;
    gradingRef.current = true;
    setBusy(true);
    setProblem(null);
    setCanRetry(false);
    let text = heard;
    let stage = heard === null ? "transcribe" : "grade";
    try {
      text ??= (await transcribeAudio(blob, exercise.id)).data?.transcription || "";
      if (!aliveRef.current) return;
      if (!text.trim()) {
        // A silent recording would fail again: record anew.
        blobRef.current = null;
        setProblem(t("examPrep.exercise.silent"));
      } else {
        stage = "grade";
        const id = responseId ?? (await submitExamResponse(sessionId, exercise.id, 0, text)).data.response_id;
        if (!aliveRef.current) return;
        const graded = await pollExamGrading(id, { signal: nextSignal() });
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
      if (!aliveRef.current || pollStopped(err)) return;
      if (stage === "grade" && movedOn(err)) {
        if (isOver(err)) onOver();
        else setUnsent(text);
        return;
      }
      setProblem(stage === "transcribe" ? t("examPrep.exercise.transcribeError") : gradeErrorText(t, err));
      setCanRetry(true);
    }
    gradingRef.current = false;
    setBusy(false);
  };

  useAwaitedGrade(waitingFor, () => grade({ heard: sent.answer, responseId: waitingFor }), gradingRef);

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
      await grade({ blob });
    }
  };

  const retry = () => {
    // Retry goes away while the recording is sent again: the card holds focus.
    focusExerciseCard();
    grade(blobRef.current ? { blob: blobRef.current } : { heard: sent.answer });
  };

  if (unsent !== null) {
    return <RemovedStep text={unsent} label={t("examPrep.exercise.heard")} onContinue={onOver} />;
  }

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
          {frenchSpaces(french, "fr")}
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
