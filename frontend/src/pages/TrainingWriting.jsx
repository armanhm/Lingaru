import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { completeExamSession, resumeExamSession } from "../api/examPrep";
import {
  countWords,
  useDraftSave,
  useLeaveGuard,
  useWritingResult,
  WritingPane,
  WritingReview,
  WritingTask,
} from "../components/exam";
import { settleWithin } from "../components/exam/settleWithin";
import { PageState } from "../components/patterns";
import { EXERCISE_ACTION, EXERCISE_PAGE, ExerciseBar, focusExerciseCard } from "../components/patterns/exercise";
import { FOCUS_SKIP_TARGET } from "../components/shell/surfaceContext";
import { HelpPanel, StuckHelp, TextVersion, TRAINING_COLOURS, TwoTexts } from "../components/training";
import { Button, cx, Dialog, GLASS_FOCUS } from "../components/ui";

/*
 * Writing in training (/exam-prep/EE/training/:sessionId): one task of the TCF
 * writing test with help beside it and no timer. The panes are exam mode's,
 * the task on the left and the writing on the right, in the app's own look; the
 * help stands between them (under the task from md, beside it from xl, and
 * between the two, closed at first, on a phone).
 *
 * The page starts from Resume and saves its text as exam mode does
 * (useDraftSave), and leaving (the bar, Escape, Back) saves first, so the text is
 * there on return; only when that fails does it ask. So does a reload or a closed
 * tab with text not saved yet. "Faire corriger"
 * confirms, saves, then ends the session; the marking is exam mode's
 * (useWritingResult, WritingReview). Learner text is never logged.
 *
 * With no clock, one text may be open on several devices for days. A save never
 * goes over a text this page has not seen: the learner reads both and chooses
 * (TwoTexts). A page with nothing unsaved takes the newest text when it is seen
 * again. When the training was ended elsewhere, words that were not marked are
 * shown above the result, to copy.
 */

const FLUSH_LIMIT_MS = 5000;
const SECTION = "EE";
const START = `/exam-prep/${SECTION}/training`;
const NO_DRAFT = { text: "", seq: 0 };
const blank = (text) => text.trim() === "";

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
  const [leaveTo, setLeaveTo] = useState(null); // where "Leave anyway" goes, while it asks
  const [theirs, setTheirs] = useState(null); // the other text { text, seq }, until the choice
  const [newer, setNewer] = useState(false); // the text was just replaced by a newer one
  const [unmarked, setUnmarked] = useState(null); // not saved when the training was ended elsewhere
  const navigate = useNavigate();
  // The text this training replaced, on its way to being marked.
  const replaced = useLocation().state?.replaced;
  // What is on the page as of now, for the answers that come later.
  const live = useRef({ text, phase, choosing: false });
  useLayoutEffect(() => {
    live.current = { text, phase, choosing: theirs !== null };
  });
  const finishingRef = useRef(false);
  const leavingRef = useRef(false);
  const retriedRef = useRef(false);
  const choseRef = useRef(false);
  // Bumped by every try and every close of the confirmation: a save that lands
  // after the learner chose to go on writing ends nothing.
  const finishTryRef = useRef(0);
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
        const draft = data.drafts?.[exercise.id] ?? NO_DRAFT;
        setTask(exercise);
        setText(draft.text);
        setInitialSeq(draft.seq);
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

  // Ended on another device or in another tab: its result, and what was not saved here.
  const endedElsewhere = () => {
    if (live.current.phase !== "running") return;
    live.current.phase = "finishing"; // at once, for a leave() waiting on the save
    finishTryRef.current += 1;
    setUnmarked(live.current.text);
    setTheirs(null);
    setConfirmOpen(false);
    setLeaveTo(null);
    setPhase("finishing");
    load().catch(() => {
      setFailure("loadFailed");
      setPhase("error");
    });
  };

  const { state, unsaved, flush, compare, settle, isUnsaved } = useDraftSave({
    sessionId,
    exerciseId: task?.id ?? null,
    text,
    enabled: phase === "running" && theirs === null,
    initialSeq,
    onClosed: endedElsewhere,
    onStale: () => meetServer(),
  });

  // Goes on with `kept`, the server's draft being `draft`.
  const goOn = (kept, draft) => {
    setText(kept);
    return settle({ seq: draft.seq, saved: draft.text, text: kept });
  };

  // Reads the server's text: another page may have saved a newer one. Nothing here is
  // replaced while it holds unsaved words; two texts with words are a choice, and so is a
  // text emptied elsewhere: this page may hold the last copy.
  const meetServer = async () => {
    const { data } = await resumeExamSession(sessionId);
    if (live.current.phase !== "running") return undefined;
    if (data.completed) {
      if (isUnsaved()) endedElsewhere();
      else showResult(data.result);
      return undefined;
    }
    const draft = data.drafts?.[task.id] ?? NO_DRAFT;
    const found = compare(draft);
    if (found === "same") return undefined;
    const mine = live.current.text;
    if (found === "own" || draft.text === mine) return goOn(mine, draft);
    const clean = !isUnsaved() || blank(mine);
    if (!clean && blank(draft.text)) return goOn(mine, draft);
    // The text on the page changes: whatever was being asked about it is off.
    finishTryRef.current += 1;
    setSaving(false);
    setConfirmOpen(false);
    setLeaveTo(null);
    if (clean && (blank(mine) || !blank(draft.text))) {
      setNewer(true);
      return goOn(draft.text, draft);
    }
    live.current.choosing = true; // at once, as above
    setTheirs(draft);
    return undefined;
  };

  const seenAgain = useRef(null);
  useEffect(() => {
    seenAgain.current = () => {
      if (phase === "running" && theirs === null && !isUnsaved()) meetServer().catch(() => {});
    };
  });
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") seenAgain.current();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const write = (value) => {
    setNewer(false);
    setText(value);
  };

  const choose = (kept) => {
    setTheirs(null);
    choseRef.current = true;
    goOn(kept, theirs);
  };

  const leave = async (to = START) => {
    if (leavingRef.current) return;
    if (theirs !== null) {
      setLeaveTo(to);
      return;
    }
    leavingRef.current = true;
    const saved = phase !== "running" || (await settleWithin(flush(), FLUSH_LIMIT_MS));
    leavingRef.current = false;
    if (saved) navigate(to, { replace: true });
    // Unless the save brought up something else to see first: another text, or the end.
    else if (live.current.phase === "running" && !live.current.choosing) setLeaveTo(to);
  };

  useLeaveGuard({
    active: phase === "running",
    // Saved, and no choice open: a reload loses nothing.
    paused: !unsaved && theirs === null,
    done: phase === "result",
    confirmOpen: leaveTo !== null,
    onBack: () => leave(),
  });

  // What had focus is gone after these: the card takes it.
  useLayoutEffect(() => {
    if (phase === "finishing" || phase === "result") focusExerciseCard();
    if (retriedRef.current && phase !== "loading") {
      retriedRef.current = false;
      focusExerciseCard();
    }
  }, [phase]);
  useLayoutEffect(() => {
    if (theirs !== null || !choseRef.current) return;
    choseRef.current = false;
    focusExerciseCard();
  }, [theirs]);

  const openConfirm = (open) => {
    finishTryRef.current += 1;
    setSaving(false);
    setConfirmOpen(open);
    setSaveFailed(false);
  };

  const finish = async () => {
    const attempt = ++finishTryRef.current;
    setSaving(true);
    setSaveFailed(false);
    const saved = await settleWithin(flush(), FLUSH_LIMIT_MS);
    if (attempt !== finishTryRef.current) return;
    setSaving(false);
    if (saved) complete();
    else setSaveFailed(true);
  };

  const leaveDialog = (
    <Dialog
      open={leaveTo !== null}
      onOpenChange={() => setLeaveTo(null)}
      title={t(theirs ? "examTraining.versions.leaveTitle" : "examTraining.leaveTitle")}
      description={t(theirs ? "examTraining.versions.leaveBody" : "examMode.writing.saveFailed")}
      footer={
        <>
          <Button variant="secondary" onClick={() => navigate(leaveTo, { replace: true })}>
            {t("examTraining.leaveAnyway")}
          </Button>
          <Button onClick={() => setLeaveTo(null)}>
            {t(theirs ? "examTraining.versions.choose" : "examTraining.keepWriting")}
          </Button>
        </>
      }
    />
  );
  // Until the result is read, whether these words were marked is not known: shown.
  const marked = phase === "result" ? (result.tasks?.[0]?.text ?? "") : null;
  const lost = unmarked !== null && !blank(unmarked) && unmarked.trim() !== marked?.trim() && (
    <div className="mb-6">
      <TextVersion as="h2" title={t("examTraining.versions.unmarked")} line={t("examTraining.versions.unmarkedLine")} text={unmarked} />
    </div>
  );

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
    content = (
      <>
        {lost}
        <WritingReview result={result} onRetry={regrade} retryFailedId={retryFailedId} />
      </>
    );
  } else if (phase === "error") {
    const retry = () => {
      if (failure === "completeFailed") {
        complete();
        return;
      }
      retriedRef.current = true;
      setPhase("loading");
      setAttempt((a) => a + 1);
    };
    content = (
      <>
        {lost}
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
  } else if (theirs !== null) {
    content = (
      <>
        <TwoTexts mine={text} theirs={theirs.text} onKeep={choose} />
        {leaveDialog}
      </>
    );
  } else {
    const words = countWords(text);
    const insert = (phrase) => paneRef.current.insert(phrase);
    content = (
      <>
        {replaced && (
          <p className="m-0 mb-4 text-small text-fg-2">
            {t("examTraining.replaced")}{" "}
            <Link
              to={`${START}/${replaced}`}
              onClick={(e) => {
                // A click that opens a new tab leaves nothing.
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                leave(`${START}/${replaced}`);
              }}
              className={cx("text-accent underline underline-offset-4", GLASS_FOCUS)}
            >
              {t("examTraining.replacedLink")}
            </Link>
          </p>
        )}
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-[3fr_2fr]">
          <div className="grid content-start gap-6 xl:grid-cols-2">
            <WritingTask task={task} headingId={headingId} />
            <HelpPanel help={task.help} onInsert={insert}>
              {(put) => <StuckHelp exerciseId={task.id} getText={() => text} onInsert={put} />}
            </HelpPanel>
          </div>
          {/* Stays in sight beside a long help panel, so a phrase tapped in is seen
              (not on a screen too low to hold it). */}
          <div className="min-w-0 self-start [@media(min-width:48rem)_and_(min-height:44rem)]:sticky [@media(min-width:48rem)_and_(min-height:44rem)]:top-24">
            <p role="status" className={newer ? "m-0 mb-3 text-body text-fg" : "sr-only"}>
              {newer && t("examTraining.versions.newer")}
            </p>
            <WritingPane
              ref={paneRef}
              value={text}
              onChange={write}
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
        {leaveDialog}
      </>
    );
  }

  const narrow = phase !== "running";
  return (
    <div className={EXERCISE_PAGE}>
      <ExerciseBar title={t("examTraining.writingTitle")} backTo={START} onLeave={() => leave()} />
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
