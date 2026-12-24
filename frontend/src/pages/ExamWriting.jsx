import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  completeExamSession,
  pauseExamSession,
  resumeExamSession,
  unpauseExamSession,
} from "../api/examPrep";
import {
  countWords,
  ExamFrame,
  ExamPausePane,
  PlainLayer,
  PRIMARY,
  SECONDARY,
  useDraftSave,
  useExamClock,
  useLeaveGuard,
  useWritingResult,
  WritingPane,
  WritingReview,
} from "../components/exam";
import { mmss } from "../components/exam/mmss";
import { CheckIcon } from "../components/icons";
import { cx } from "../components/ui/cx";

/*
 * The TCF writing test (/exam-prep/EE/exam/:sessionId): the full test (three
 * tasks) or one task, held on the server like reading and listening. The page
 * always starts from Resume, so a reload loses nothing: the tasks, the clock
 * and the drafts (it opens on the first task).
 *
 * Two panes from md: the task on the left (its number, the instructions and,
 * for task 3, the two documents), the writing on the right; stacked below md,
 * the task first. In the full test the learner moves freely between the tasks
 * (the steps in the top bar, or previous and next below); each task keeps its
 * own text and caret. The texts autosave (useDraftSave), and every step that
 * changes what is on screen saves first: a move, a pause, the end.
 *
 * The test ends on "Terminer l'épreuve" or "Quitter l'épreuve" (one
 * confirmation, with the time left and the tasks under their minimum), or
 * when the time is up. Finishing saves what is unsaved first, waiting at most
 * FLUSH_LIMIT_MS (well inside the server's 10 s grace after the deadline).
 * The learner's finish completes only once everything is saved: otherwise the
 * confirmation stays open, says so, and offers "Réessayer" or "Terminer quand
 * même" (with what the server has). Time up completes after the wait, saved
 * or not. The tasks are then graded on the server and the result shows
 * (WritingReview), kept up to date by useWritingResult while grading goes on.
 * Learner text is never logged.
 *
 * Paused, only the pause pane shows: no task, no text. A pause saves first
 * (the text is read only meanwhile) and is refused when the text could not
 * be saved, unless the server refused it only because the test is already
 * paused there; while text is unsaved, a reload or a closed tab asks first,
 * paused or not. Back from the pause, the same task and text are there, the
 * caret at the end of the text.
 */

const FLUSH_LIMIT_MS = 5000;

// What a save resolves to (true: all saved), or false after `ms`: a save
// that hangs never holds up the page.
const settleWithin = (promise, ms) =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    promise.then(
      (saved) => {
        clearTimeout(timer);
        resolve(saved);
      },
      () => {
        clearTimeout(timer);
        resolve(false);
      },
    );
  });

const SECTION = "EE";

export default function ExamWriting() {
  const { t } = useTranslation();
  const { sessionId } = useParams();
  // loading | running | finishing | result | error
  const [phase, setPhase] = useState("loading");
  const [failure, setFailure] = useState(null); // notFound | loadFailed | completeFailed
  const [attempt, setAttempt] = useState(0);
  const [body, setBody] = useState(null);
  // exercise id -> the learner's text
  const [texts, setTexts] = useState({});
  const [initialSeq, setInitialSeq] = useState(0);
  const [index, setIndex] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // The learner's finish: idle, saving the texts first, failed to save, or
  // saving again after that failure ("retrying": the failure stays on screen).
  const [finishSave, setFinishSave] = useState("idle");
  // Bumped by every finish try and every close: a late answer is ignored.
  const finishTryRef = useRef(0);
  const retryRef = useRef(null);
  const [screenError, setScreenError] = useState(null); // pauseFailed | unpauseFailed | saveFailed
  // A pause or unpause request, or a move between tasks, on its way.
  const [pauseBusy, setPauseBusy] = useState(false);
  const [moving, setMoving] = useState(false);
  const pauseBusyRef = useRef(false);
  const movingRef = useRef(false);
  const finishingRef = useRef(false);
  const pauseButtonRef = useRef(null);
  const refocusRef = useRef(false);
  const caretToEndRef = useRef(false);
  // exercise id -> [selectionStart, selectionEnd] when the learner left it
  const caretsRef = useRef({});
  const headingRef = useRef(null);
  const writingRef = useRef(null);
  const contentRef = useRef(null);
  const headingId = useId();

  // Graded on the server: the hook asks again until it is over, and on retry.
  const { result, setResult, retry: regrade, retryFailedId } = useWritingResult(sessionId);
  const clock = useExamClock(body);
  const exercises = body?.exercises ?? [];
  const task = exercises[index] ?? null;
  const taskId = task?.id ?? null;
  const text = taskId === null ? "" : (texts[taskId] ?? "");
  const multi = exercises.length > 1;

  // `complete` is defined below and needs the flush; the draft hook calls it
  // back when the server closes the test.
  const closedRef = useRef(() => {});
  const draft = useDraftSave({
    sessionId,
    exerciseId: taskId,
    text,
    // Off until the drafts are in (the first text seen is the server's).
    enabled: phase === "running" && !clock.paused,
    initialSeq,
    onClosed: () => closedRef.current(),
  });
  const { flush, heldByPause } = draft;

  const showResult = useCallback((data) => {
    setResult(data);
    setPhase("result");
  }, [setResult]);

  const applyBody = useCallback(
    (data) => {
      // A test of another section (a typed address) is not found here.
      const section = data?.completed ? data.result?.section : data?.section;
      if (section !== SECTION) {
        setFailure("notFound");
        setPhase("error");
        return;
      }
      if (data?.completed) {
        showResult(data.result);
        return;
      }
      const drafts = data.drafts ?? {};
      setTexts(Object.fromEntries((data.exercises ?? []).map((ex) => [ex.id, drafts[ex.id]?.text ?? ""])));
      setInitialSeq(Math.max(0, ...Object.values(drafts).map((d) => d?.seq ?? 0)));
      setBody(data);
      setIndex(0);
      setScreenError(null);
      setPhase("running");
    },
    [showResult],
  );

  useEffect(() => {
    let live = true;
    resumeExamSession(sessionId)
      .then(({ data }) => live && applyBody(data))
      .catch((err) => {
        if (!live) return;
        const status = err?.response?.status;
        setFailure(status === 404 || status === 400 ? "notFound" : "loadFailed");
        setPhase("error");
      });
    return () => {
      live = false;
    };
  }, [sessionId, applyBody, attempt]);

  // Save what is unsaved (for a while at most, unless `saveFirst` is false),
  // then complete, once. It sets no state before its requests, so the
  // time-up effect may call it.
  const complete = useCallback((saveFirst = true) => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    const failed = () => {
      finishingRef.current = false;
      setFailure("completeFailed");
      setPhase("error");
    };
    (saveFirst ? settleWithin(flush(), FLUSH_LIMIT_MS) : Promise.resolve())
      .then(() => completeExamSession(sessionId))
      .then(({ data }) => showResult(data))
      .catch((err) => {
        // 400: already completed (by the cleanup, a Resume, or a race with
        // the timer). Resume then answers with the result.
        if (err?.response?.status !== 400) {
          failed();
          return;
        }
        resumeExamSession(sessionId)
          .then(({ data }) => (data?.completed ? showResult(data.result) : failed()))
          .catch(failed);
      });
  }, [flush, sessionId, showResult]);

  const finish = useCallback(
    (saveFirst = true) => {
      finishTryRef.current += 1;
      setConfirmOpen(false);
      setFinishSave("idle");
      setPhase((p) => (p === "running" || p === "error" ? "finishing" : p));
      complete(saveFirst);
    },
    [complete],
  );

  const changeConfirmOpen = (open) => {
    finishTryRef.current += 1;
    setConfirmOpen(open);
    setFinishSave("idle");
  };

  // The learner's finish (and its retry): complete once every text is saved.
  const tryFinish = async () => {
    if (finishSave === "saving" || finishSave === "retrying") return;
    const attempt = ++finishTryRef.current;
    setFinishSave(finishSave === "failed" ? "retrying" : "saving");
    const saved = await settleWithin(flush(), FLUSH_LIMIT_MS);
    // Closed, retried, or finished another way meanwhile.
    if (attempt !== finishTryRef.current || finishingRef.current) return;
    if (saved) finish();
    else setFinishSave("failed");
  };

  useEffect(() => {
    if (finishSave === "failed") retryRef.current?.focus();
  }, [finishSave]);

  // An automatic retry saved the text: the save alert is out of date.
  const [wasUnsaved, setWasUnsaved] = useState(draft.unsaved);
  if (wasUnsaved !== draft.unsaved) {
    setWasUnsaved(draft.unsaved);
    if (!draft.unsaved && screenError === "saveFailed") setScreenError(null);
  }

  // The server took no more drafts (completed, or its deadline passed).
  useLayoutEffect(() => {
    closedRef.current = finish;
  });

  const runningOut = clock.mode === "countdown" && !clock.paused && clock.expired;
  const timeUp = phase === "running" && runningOut;

  useEffect(() => {
    if (timeUp) complete();
  }, [timeUp, complete]);

  const textarea = () => writingRef.current?.querySelector("textarea") ?? null;

  // A new task: its heading takes focus, the content starts from its top,
  // and the caret is where the learner left this task.
  useLayoutEffect(() => {
    if (taskId === null) return;
    if (contentRef.current) contentRef.current.scrollTop = 0;
    headingRef.current?.focus({ preventScroll: true });
    const caret = caretsRef.current[taskId];
    if (caret) textarea()?.setSelectionRange(caret[0], caret[1]);
  }, [taskId]);

  // Back from a pause: the writing again, the caret at the end of the text.
  useLayoutEffect(() => {
    if (clock.paused || !caretToEndRef.current) return;
    const area = textarea();
    if (!area) return;
    caretToEndRef.current = false;
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
  }, [clock.paused]);

  useEffect(() => {
    if (pauseBusy || !refocusRef.current) return;
    refocusRef.current = false;
    const active = document.activeElement;
    if (!active || active === document.body || active === pauseButtonRef.current) {
      pauseButtonRef.current?.focus();
    }
  }, [pauseBusy]);

  // Pause saves first and does not go without the text saved (a text the
  // server refused only because it is already paused goes once the test runs
  // again).
  const changeClock = async (pause) => {
    if (pauseBusyRef.current || movingRef.current) return;
    pauseBusyRef.current = true;
    setPauseBusy(true);
    setScreenError(null);
    try {
      if (pause && !(await settleWithin(flush(), FLUSH_LIMIT_MS)) && !heldByPause()) {
        setScreenError("saveFailed");
        return;
      }
      const { data } = await (pause ? pauseExamSession : unpauseExamSession)(sessionId);
      if (!pause) caretToEndRef.current = true;
      setBody((b) => (b ? { ...b, ...data } : b));
      if (!pause) flush();
    } catch (err) {
      const status = err?.response?.status;
      const code = err?.response?.data?.code;
      if ((status === 409 && code === "deadline_passed") || (status === 400 && code === "completed")) {
        finish();
      } else {
        setScreenError(pause ? "pauseFailed" : "unpauseFailed");
      }
    } finally {
      refocusRef.current = true;
      pauseBusyRef.current = false;
      setPauseBusy(false);
    }
  };

  // Another task: this one's text is saved first, and its caret kept.
  const goTo = async (to) => {
    if (movingRef.current || pauseBusyRef.current || to === index || to < 0 || to >= exercises.length) return;
    movingRef.current = true;
    setMoving(true);
    const area = textarea();
    if (area && taskId !== null) caretsRef.current[taskId] = [area.selectionStart, area.selectionEnd];
    await settleWithin(flush(), FLUSH_LIMIT_MS);
    setIndex(to);
    movingRef.current = false;
    setMoving(false);
  };

  // A reload, a closed tab or Back asks first while the test runs (and while
  // its last texts are being saved), and after a failed end while a text is
  // not saved; paused, only while a text is not saved.
  useLeaveGuard({
    active: phase === "running" || phase === "finishing" || (phase === "error" && draft.unsaved),
    // Paused, nothing can be lost, unless a text is not saved yet.
    paused: clock.paused && !draft.unsaved,
    done: phase === "result",
    confirmOpen,
    // The error page has no confirmation: its own buttons say what to do.
    onBack: () => {
      if (phase !== "error") changeConfirmOpen(true);
    },
  });

  if (phase === "loading" || phase === "finishing" || timeUp) {
    // Ending waits for the marking (locally, the AI's): it can take a while.
    const message = phase === "loading" ? "examMode.page.loading" : "examMode.writing.marking";
    return (
      <PlainLayer section={SECTION}>
        <p role="status" className="text-body text-exam-ink-2">
          {t(message)}
        </p>
      </PlainLayer>
    );
  }

  if (phase === "result") {
    return (
      <PlainLayer section={SECTION}>
        <WritingReview result={result} onRetry={regrade} retryFailedId={retryFailedId} />
      </PlainLayer>
    );
  }

  if (phase === "error" || !task) {
    const retry = () => {
      if (failure === "completeFailed") {
        finish();
        return;
      }
      setPhase("loading");
      setAttempt((a) => a + 1);
    };
    return (
      <PlainLayer section={SECTION}>
        <p role="alert" className="text-body text-exam-ink">
          {t(`examMode.page.${failure ?? "notFound"}`)}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          {failure && failure !== "notFound" && (
            <button type="button" onClick={retry} className={PRIMARY}>
              {t("examMode.page.retry")}
            </button>
          )}
          <BackLink />
        </div>
      </PlainLayer>
    );
  }

  const stepsOff = clock.paused || pauseBusy || moving;
  const wordsOf = (ex) => countWords(texts[ex.id] ?? "");

  const steps = multi ? (
    <nav aria-label={t("examMode.writing.steps")}>
      <ol className="flex flex-wrap gap-2">
        {exercises.map((ex, i) => {
          const current = i === index;
          return (
            <li key={ex.id}>
              <button
                type="button"
                onClick={() => goTo(i)}
                disabled={stepsOff}
                aria-current={current ? "step" : undefined}
                className={cx(
                  "inline-flex min-h-11 items-center gap-1 rounded-md border px-3 text-small font-medium",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-exam-accent",
                  "disabled:cursor-not-allowed disabled:opacity-60",
                  current
                    ? "border-exam-accent bg-exam-accent text-white"
                    : "border-exam-line bg-exam-pane text-exam-ink hover:bg-exam-frame",
                )}
              >
                {t("examMode.writing.task", { n: ex.task_number })}
                {wordsOf(ex) >= ex.word_min && (
                  <>
                    {" "}
                    <CheckIcon size={16} mono />
                    <span className="sr-only">{t("examMode.writing.reached")}</span>
                  </>
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  ) : null;

  const confirmLines = [
    clock.mode === "countdown" && (
      <p key="time">{t("examMode.writing.timeLeft", { time: mmss(clock.seconds ?? 0) })}</p>
    ),
    ...exercises
      .filter((ex) => wordsOf(ex) < ex.word_min)
      .map((ex) => (
        <p key={ex.id}>
          {t("examMode.writing.belowMin", { n: ex.task_number, count: wordsOf(ex), min: ex.word_min })}
        </p>
      )),
    (finishSave === "failed" || finishSave === "retrying") && (
      <p key="saveFailed" role="alert" className="rounded-md border-2 border-exam-bad px-3 py-2 text-exam-bad">
        {t("examMode.writing.saveFailed")}
      </p>
    ),
  ].filter(Boolean);

  // While "Réessayer" saves, the failed choice stays (Réessayer off, keeping
  // its focus), so nothing jumps under the learner.
  const confirmActions =
    finishSave === "failed" || finishSave === "retrying" ? (
      <>
        <button
          ref={retryRef}
          type="button"
          onClick={tryFinish}
          aria-disabled={finishSave === "retrying" || undefined}
          className={cx(SECONDARY, finishSave === "retrying" && "cursor-wait opacity-60")}
        >
          {t("examMode.page.retry")}
        </button>
        <button type="button" onClick={() => finish(false)} className={PRIMARY}>
          {t("examMode.writing.finishAnyway")}
        </button>
      </>
    ) : (
      <>
        <button type="button" onClick={() => changeConfirmOpen(false)} className={SECONDARY}>
          {t("examMode.frame.keepGoing")}
        </button>
        <button type="button" onClick={tryFinish} disabled={finishSave === "saving"} className={PRIMARY}>
          {t("examMode.frame.end")}
        </button>
      </>
    );

  const content = (
    <div className="grid gap-6 md:grid-cols-2">
      <section
        aria-labelledby={headingId}
        className="min-w-0 border-exam-line max-md:border-b max-md:pb-6 md:border-r md:pr-6"
      >
        <h2 id={headingId} ref={headingRef} tabIndex={-1} className="text-h4 text-exam-ink focus:outline-hidden">
          {t("examMode.writing.task", { n: task.task_number })}
        </h2>
        <p lang="fr" className="mt-3 whitespace-pre-line break-words text-body text-exam-ink">
          {task.prompt_fr}
        </p>
        {task.documents?.length > 0 && (
          <div className="mt-6 grid gap-4">
            {task.documents.map((doc, i) => (
              <article key={i} className="rounded-md border border-exam-line p-3">
                <h3 lang="fr" className="text-small font-semibold text-exam-ink">
                  {doc.title}
                </h3>
                <p lang="fr" className="mt-1 whitespace-pre-line break-words text-body text-exam-ink">
                  {doc.text}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>
      <div ref={writingRef} className="min-w-0">
        <WritingPane
          key={task.id}
          value={text}
          onChange={(value) => setTexts((all) => ({ ...all, [task.id]: value }))}
          wordMin={task.word_min}
          wordMax={task.word_max}
          label={t("examMode.writing.answerLabel", { n: task.task_number })}
          saveState={draft.state}
          // Nothing typed between the pause's save and the pause.
          readOnly={pauseBusy}
        />
      </div>
    </div>
  );

  return (
    <ExamFrame
      section={SECTION}
      steps={steps}
      note={null}
      wide
      secondsLeft={clock.seconds}
      clockMode={clock.mode}
      paused={clock.paused}
      onPause={() => changeClock(true)}
      onUnpause={() => changeClock(false)}
      pauseBusy={pauseBusy || moving}
      pauseButtonRef={pauseButtonRef}
      onQuit={tryFinish}
      confirmOpen={confirmOpen}
      onConfirmOpenChange={changeConfirmOpen}
      confirmBody={confirmLines.length > 0 ? confirmLines : undefined}
      confirmActions={confirmActions}
      contentRef={contentRef}
      footer={
        <>
          {multi && (
            <>
              <button type="button" onClick={() => goTo(index - 1)} disabled={stepsOff || index === 0} className={SECONDARY}>
                {t("examMode.writing.previous")}
              </button>
              <button
                type="button"
                onClick={() => goTo(index + 1)}
                disabled={stepsOff || index === exercises.length - 1}
                className={SECONDARY}
              >
                {t("examMode.writing.next")}
              </button>
            </>
          )}
          <button type="button" onClick={() => changeConfirmOpen(true)} className={PRIMARY}>
            {t("examMode.writing.finish")}
          </button>
        </>
      }
    >
      {clock.paused ? (
        <ExamPausePane
          secondsLeft={clock.seconds}
          mode={clock.mode}
          onUnpause={() => changeClock(false)}
          busy={pauseBusy}
        />
      ) : (
        content
      )}
      {screenError && (
        <p role="alert" className="mt-6 rounded-md border-2 border-exam-bad px-3 py-2 text-body text-exam-bad">
          {t(screenError === "saveFailed" ? "examMode.writing.saveFailed" : `examMode.page.${screenError}`)}
        </p>
      )}
    </ExamFrame>
  );
}

function BackLink({ className }) {
  const { t } = useTranslation();
  return (
    <Link to={`/exam-prep/${SECTION}`} className={cx(SECONDARY, "no-underline", className)}>
      {t("examMode.page.back")}
    </Link>
  );
}
