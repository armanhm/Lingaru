import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { completeExamSession, resumeExamSession } from "../api/examPrep";
import { countWords, useDraftSave, useWritingResult, WritingPane, WritingReview, WritingTask } from "../components/exam";
import { settleWithin } from "../components/exam/settleWithin";
import { PageState } from "../components/patterns";
import { EXERCISE_ACTION, EXERCISE_PAGE, ExerciseBar, focusExerciseCard } from "../components/patterns/exercise";
import { FOCUS_SKIP_TARGET } from "../components/shell/surfaceContext";
import { HelpPanel, StuckHelp, TRAINING_COLOURS } from "../components/training";
import { Button, cx, Dialog } from "../components/ui";

/*
 * Writing in training (/exam-prep/EE/training/:sessionId): one task of the TCF
 * writing test with help beside it and no timer. The panes are exam mode's,
 * the task on the left and the writing on the right, in the app's own look; the
 * help stands between them (under the task from md, beside it from xl, and
 * between the two, closed at first, on a phone).
 *
 * The page starts from Resume and saves its text as exam mode does
 * (useDraftSave), so leaving asks nothing: the text is there on return. Only a
 * reload or a closed tab with text not saved yet asks first. "Faire corriger"
 * confirms, saves, then ends the session; the marking is exam mode's
 * (useWritingResult, WritingReview). Learner text is never logged.
 */

const FLUSH_LIMIT_MS = 5000;
const SECTION = "EE";
const START = `/exam-prep/${SECTION}/training`;

export default function TrainingWriting() {
  const { sessionId } = useParams();
  // Another session is another page: no text or result is carried over.
  return <Training key={sessionId} sessionId={sessionId} />;
}

function Training({ sessionId }) {
  const { t } = useTranslation();
  // loading | running | finishing | result | error
  const [phase, setPhase] = useState("loading");
  const [failure, setFailure] = useState(null); // notFound | loadFailed | completeFailed
  const [attempt, setAttempt] = useState(0);
  const [task, setTask] = useState(null);
  const [text, setText] = useState("");
  const [initialSeq, setInitialSeq] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const finishingRef = useRef(false);
  const paneRef = useRef(null);
  const headingId = useId();
  const { result, setResult, retry: regrade, retryFailedId } = useWritingResult(sessionId);

  const showResult = useCallback(
    (data) => {
      setResult(data);
      setPhase("result");
    },
    [setResult],
  );

  // Where the session stands on the server: its task and text, or its result.
  const load = useCallback(
    () =>
      resumeExamSession(sessionId).then(({ data }) => {
        if ((data.completed ? data.result : data)?.kind !== "training") {
          setFailure("notFound");
          setPhase("error");
          return;
        }
        if (data.completed) {
          showResult(data.result);
          return;
        }
        const [exercise] = data.exercises;
        const draft = data.drafts?.[exercise.id];
        setTask(exercise);
        setText(draft?.text ?? "");
        setInitialSeq(draft?.seq ?? 0);
        setPhase("running");
      }),
    [sessionId, showResult],
  );

  useEffect(() => {
    let live = true;
    load().catch((err) => {
      if (!live) return;
      const status = err?.response?.status;
      setFailure(status === 404 || status === 400 ? "notFound" : "loadFailed");
      setPhase("error");
    });
    return () => {
      live = false;
    };
  }, [load, attempt]);

  // Ends the session; one already ended (a new training was started elsewhere)
  // answers 400, and Resume then has its result.
  const complete = useCallback(() => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    setConfirmOpen(false);
    setPhase("finishing");
    completeExamSession(sessionId)
      .then(({ data }) => showResult(data))
      .catch((err) => {
        if (err?.response?.status === 400) return load();
        throw err;
      })
      .catch(() => {
        setFailure("completeFailed");
        setPhase("error");
      })
      .finally(() => {
        finishingRef.current = false;
      });
  }, [load, sessionId, showResult]);

  const { state, unsaved, flush } = useDraftSave({
    sessionId,
    exerciseId: task?.id ?? null,
    text,
    enabled: phase === "running",
    initialSeq,
    onClosed: complete,
  });

  useEffect(() => {
    if (!unsaved) return undefined;
    const ask = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [unsaved]);

  // What had focus is gone after these: the card takes it.
  useLayoutEffect(() => {
    if (phase === "finishing" || phase === "result") focusExerciseCard();
  }, [phase]);

  const openConfirm = (open) => {
    setConfirmOpen(open);
    setSaveFailed(false);
  };

  const finish = async () => {
    setSaving(true);
    setSaveFailed(false);
    const saved = await settleWithin(flush(), FLUSH_LIMIT_MS);
    setSaving(false);
    if (saved) complete();
    else setSaveFailed(true);
  };

  let content;
  if (phase === "loading" || phase === "finishing") {
    content = (
      <PageState
        kind="loading"
        on="panel"
        message={t(phase === "loading" ? "examTraining.loading" : "examMode.writing.marking")}
      />
    );
  } else if (phase === "result") {
    content = <WritingReview result={result} onRetry={regrade} retryFailedId={retryFailedId} />;
  } else if (phase === "error") {
    const retry = () => {
      if (failure === "completeFailed") {
        complete();
        return;
      }
      setPhase("loading");
      setAttempt((a) => a + 1);
    };
    content = (
      <>
        <PageState
          kind="error"
          on="panel"
          message={t(`examTraining.${failure}`)}
          onRetry={failure === "notFound" ? undefined : retry}
        />
        <Link to={START} className={cx(EXERCISE_ACTION.secondary, "mt-4 no-underline")}>
          {t("examTraining.back")}
        </Link>
      </>
    );
  } else {
    const words = countWords(text);
    const insert = (phrase) => paneRef.current.insert(phrase);
    content = (
      <>
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-[3fr_2fr]">
          <div className="grid content-start gap-6 xl:grid-cols-2">
            <WritingTask task={task} headingId={headingId} />
            <HelpPanel help={task.help} onInsert={insert}>
              <StuckHelp exerciseId={task.id} getText={() => text} onInsert={insert} />
            </HelpPanel>
          </div>
          {/* Stays in sight beside a long help panel, so a phrase tapped in is seen. */}
          <div className="min-w-0 md:sticky md:top-24 md:self-start">
            <WritingPane
              ref={paneRef}
              value={text}
              onChange={setText}
              wordMin={task.word_min}
              wordMax={task.word_max}
              label={t("examMode.writing.answerLabel", { n: task.task_number })}
              saveState={state}
            />
            <div className="mt-4 flex justify-end">
              <Button onClick={() => openConfirm(true)} disabled={words === 0}>
                {t("examTraining.finish")}
              </Button>
            </div>
          </div>
        </div>
        <Dialog
          open={confirmOpen}
          onOpenChange={openConfirm}
          title={t("examTraining.confirmTitle")}
          description={t("examTraining.confirmBody")}
          footer={
            <>
              <Button variant="secondary" onClick={() => openConfirm(false)}>
                {t("examTraining.keepWriting")}
              </Button>
              <Button onClick={finish} loading={saving}>
                {t("examTraining.finish")}
              </Button>
            </>
          }
        >
          {(words < task.word_min || words > task.word_max) && (
            <p className="m-0">
              {t("examTraining.outOfRange", { count: words, min: task.word_min, max: task.word_max })}
            </p>
          )}
          {saveFailed && (
            <p role="alert" className="m-0 mt-2 text-err">
              {t("examMode.writing.saveFailed")}
            </p>
          )}
        </Dialog>
      </>
    );
  }

  const narrow = phase !== "running";
  return (
    <div className={EXERCISE_PAGE}>
      <ExerciseBar title={t("examTraining.writingTitle")} backTo={START} />
      <section
        id={FOCUS_SKIP_TARGET}
        tabIndex={-1}
        aria-label={t("examTraining.writingTitle")}
        className={cx(
          "glass-sheet mx-auto mt-4 w-full rounded-panel p-4 focus:outline-hidden focus-visible:ring-2",
          "focus-visible:ring-accent sm:p-6",
          narrow ? "max-w-3xl" : "max-w-7xl",
          TRAINING_COLOURS,
        )}
      >
        {content}
      </section>
    </div>
  );
}
