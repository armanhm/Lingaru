import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  completeExamSession,
  pauseExamSession,
  resumeExamSession,
  submitExamResponse,
  unpauseExamSession,
} from "../api/examPrep";
import {
  AnswerChoices,
  ExamFrame,
  ExamPausePane,
  ExamReview,
  PlayOnceAudio,
  useExamClock,
} from "../components/exam";
import { cx } from "../components/ui/cx";

/*
 * Exam mode for reading (CE) and listening (CO) (/exam-prep/:section/exam/:sessionId):
 * a timed test the server holds. The page always starts from Resume, so a
 * reload loses nothing: the drawn questions, the position, the deadline and
 * the answers so far. Reading shows one question per screen, the text on the
 * left; listening shows one screen per recording, all its questions readable
 * before the one play. "Valider et continuer" sends the screen's open answers
 * in order, one awaited request each. There is no way back: the browser's
 * Back opens the quit confirmation, and a reload or a closed tab asks first.
 * The test ends on the last answer, on "Terminer", or when the time is up;
 * then the review shows. Learner text is never logged.
 *
 * The clock is the server's too: timed (a countdown) or untimed (the time
 * spent), and either can be paused. A paused test shows only the pause pane:
 * the document, the recording and the questions are not rendered at all, so
 * nothing can be read or answered and the answer keys do nothing. A recording
 * playing when the pause is asked for is held (paused) and its position kept
 * for this page, so it comes back paused at that point.
 */

const keyOf = (exerciseId, questionIndex) => `${exerciseId}:${questionIndex}`;
// A recording's one play is remembered for the session in this tab, so a
// reload cannot replay it. Storage that refuses (a private window) only
// forgets.
const playedKey = (sessionId, exerciseId) => `exam_played_${sessionId}_${exerciseId}`;
const wasPlayed = (key) => {
  try {
    return sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
};
const markPlayed = (key) => {
  try {
    sessionStorage.setItem(key, "1");
  } catch {
    // Forgotten on reload, nothing worse.
  }
};

const BUTTON =
  "inline-flex min-h-11 items-center justify-center rounded-md border px-4 text-body font-medium " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-exam-accent " +
  "motion-safe:transition-colors motion-safe:duration-150";
const PRIMARY = cx(
  BUTTON,
  "border-exam-accent bg-exam-accent text-white",
  "disabled:cursor-not-allowed disabled:border-exam-line disabled:bg-exam-pane disabled:text-exam-ink-2",
);
const SECONDARY = cx(BUTTON, "border-exam-line bg-exam-pane text-exam-ink hover:bg-exam-frame");

/*
 * The screens of a running session, in draw order. Each drawn question
 * finds its exercise and its question (the payload keeps only the drawn
 * questions, in their order); a question whose exercise is gone is left out.
 * Reading: one question per screen. Listening: one screen per run of a
 * recording's questions.
 */
function buildScreens(body) {
  const byId = new Map((body.exercises ?? []).map((ex) => [ex.id, ex]));
  const drawnOf = new Map();
  for (const d of body.drawn ?? []) {
    if (!drawnOf.has(d.exercise_id)) drawnOf.set(d.exercise_id, []);
    drawnOf.get(d.exercise_id).push(d.question_index);
  }
  drawnOf.forEach((list) => list.sort((a, b) => a - b));

  const screens = [];
  (body.drawn ?? []).forEach((d, index) => {
    const exercise = byId.get(d.exercise_id);
    const question = exercise?.content?.questions?.[drawnOf.get(d.exercise_id).indexOf(d.question_index)];
    if (!question) return;
    const item = { index, exerciseId: d.exercise_id, questionIndex: d.question_index, question };
    const last = screens[screens.length - 1];
    if (body.section === "CO" && last && last.exercise.id === exercise.id) last.items.push(item);
    else screens.push({ exercise, items: [item] });
  });
  return screens;
}

const typesText = (el) =>
  el instanceof HTMLElement &&
  (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

export default function ExamMode() {
  const { t } = useTranslation();
  const { section: sectionParam, sessionId } = useParams();
  const [phase, setPhase] = useState("loading"); // loading | running | finishing | review | error
  const [failure, setFailure] = useState(null); // notFound | loadFailed | completeFailed
  const [attempt, setAttempt] = useState(0);
  const [body, setBody] = useState(null);
  const [position, setPosition] = useState(0);
  const [choices, setChoices] = useState({});
  const [result, setResult] = useState(null);
  const [sending, setSending] = useState(false);
  const [screenError, setScreenError] = useState(null); // sendFailed | stuck
  const [confirmOpen, setConfirmOpen] = useState(false);
  // A pause or unpause request on its way.
  const [pauseBusy, setPauseBusy] = useState(false);
  // Where each recording was when last heard of (seconds, by exercise), and
  // the copy the players read when they mount again after a pause.
  const audioAtRef = useRef({});
  const [audioAt, setAudioAt] = useState({});
  const sendingRef = useRef(false);
  const pauseBusyRef = useRef(false);
  const pauseButtonRef = useRef(null);
  // Focus goes back to the Pause button after a reply, unless the pause pane
  // took it.
  const refocusRef = useRef(false);
  const finishingRef = useRef(false);
  // The first question of the screen that has already been rebuilt once
  // after a behind_position: a second one there is an error, not a loop.
  const resumedAtRef = useRef(null);
  // The Back guard's history entry: null before the first, false once Back
  // has used it, true while it is in place.
  const guardRef = useRef(null);
  const headingRef = useRef(null);
  // The frame's scrolling content region.
  const contentRef = useRef(null);

  const section = body?.section ?? sectionParam;
  const clock = useExamClock(body);

  const showResult = useCallback((data) => {
    setResult(data);
    setBody(null);
    setPhase("review");
  }, []);

  const applyBody = useCallback(
    (data) => {
      if (data?.completed) {
        showResult(data.result);
        return;
      }
      setBody(data);
      setPosition(data.position ?? 0);
      setChoices({ ...(data.answers ?? {}) });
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

  // Complete, once whoever asks (the last answer, "Terminer", the time).
  // It sets no state before its request, so the time-up effect may call it.
  const complete = useCallback(() => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    const failed = () => {
      finishingRef.current = false;
      setFailure("completeFailed");
      setPhase("error");
    };
    completeExamSession(sessionId)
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
  }, [sessionId, showResult]);

  const finish = () => {
    setConfirmOpen(false);
    setPhase("finishing");
    complete();
  };

  const screens = useMemo(() => (body ? buildScreens(body) : []), [body]);
  const current = screens.find((s) => s.items.some((it) => it.index >= position)) ?? null;
  const open = current ? current.items.filter((it) => it.index >= position) : [];
  const ready = open.length > 0 && open.every((it) => choices[keyOf(it.exerciseId, it.questionIndex)]);
  // Time up (only a running countdown runs out), or nothing left to answer
  // (a resume after the last answer).
  const runningOut = clock.mode === "countdown" && !clock.paused && clock.expired;
  const timeUp = phase === "running" && (runningOut || !current);
  const canValidate = phase === "running" && !timeUp && !clock.paused && ready && !sending && !pauseBusy;
  const firstIndex = current?.items[0].index ?? null;
  const exerciseId = current?.exercise.id ?? null;

  useEffect(() => {
    if (timeUp) complete();
  }, [timeUp, complete]);

  // A new text or recording starts from its top; the next question of the
  // same text keeps the learner's place in it.
  useEffect(() => {
    if (exerciseId !== null && contentRef.current) contentRef.current.scrollTop = 0;
  }, [exerciseId]);

  // A new screen: its heading takes focus, so the new question is read out
  // and the keys start from it. Without scrolling: on a narrow reading
  // screen the heading sits under the text, which is read first.
  useEffect(() => {
    if (firstIndex !== null) headingRef.current?.focus({ preventScroll: true });
  }, [firstIndex]);

  const resumeOnce = async () => {
    try {
      const { data } = await resumeExamSession(sessionId);
      applyBody(data);
    } catch {
      setScreenError("sendFailed");
    }
  };

  // Pause or unpause: the reply is the clock's new state, merged into the
  // body. A test that is over meanwhile (the deadline passed, or closed)
  // shows its result through Resume.
  const changeClock = async (pause) => {
    if (pauseBusyRef.current) return;
    pauseBusyRef.current = true;
    setPauseBusy(true);
    setScreenError(null);
    try {
      const { data } = await (pause ? pauseExamSession : unpauseExamSession)(sessionId);
      setAudioAt({ ...audioAtRef.current });
      setBody((b) => (b ? { ...b, ...data } : b));
    } catch (err) {
      const status = err?.response?.status;
      const code = err?.response?.data?.code;
      if ((status === 409 && code === "deadline_passed") || (status === 400 && code === "completed")) {
        await resumeOnce();
      } else {
        setScreenError("sendFailed");
      }
    } finally {
      refocusRef.current = true;
      pauseBusyRef.current = false;
      setPauseBusy(false);
    }
  };

  useEffect(() => {
    if (pauseBusy || !refocusRef.current) return;
    refocusRef.current = false;
    const active = document.activeElement;
    if (!active || active === document.body || active === pauseButtonRef.current) {
      pauseButtonRef.current?.focus();
    }
  }, [pauseBusy]);

  const validate = async () => {
    if (sendingRef.current || !canValidate) return;
    sendingRef.current = true;
    setSending(true);
    setScreenError(null);
    try {
      for (const it of open) {
        const answer = choices[keyOf(it.exerciseId, it.questionIndex)];
        const { data } = await submitExamResponse(sessionId, it.exerciseId, it.questionIndex, answer);
        setPosition((p) => Math.max(p, data?.position ?? it.index + 1));
      }
    } catch (err) {
      const status = err?.response?.status;
      const code = err?.response?.data?.code;
      if (status === 409 && code === "deadline_passed") {
        // The time-up may have completed the test meanwhile: its review (or
        // its request) is then under way and the phase stays as it is.
        setPhase((p) => (p === "running" ? "finishing" : p));
        complete();
      } else if (status === 409 && code === "paused") {
        // Paused elsewhere (another tab): Resume opens on the pause pane.
        await resumeOnce();
      } else if ((status === 409 && code === "behind_position") || status === 400) {
        // The server is elsewhere (another tab, or the test was closed):
        // rebuild from it once.
        if (resumedAtRef.current === firstIndex) {
          setScreenError("stuck");
        } else {
          resumedAtRef.current = firstIndex;
          await resumeOnce();
        }
      } else if (status === 409 || status === 404) {
        setScreenError("stuck");
      } else {
        setScreenError("sendFailed");
      }
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  // Enter validates (the answer buttons leave Enter to the page); a dialog,
  // a button, a link or a text field keeps its own Enter.
  const validateRef = useRef(validate);
  useLayoutEffect(() => {
    validateRef.current = validate;
  });
  useEffect(() => {
    if (phase !== "running") return undefined;
    const onKey = (e) => {
      if (e.key !== "Enter" || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const target = e.target;
      if (target instanceof Element && target.closest('[role="dialog"]')) return;
      if (typesText(target)) return;
      if (target instanceof HTMLElement && target.tagName === "A") return;
      if (target instanceof HTMLElement && target.tagName === "BUTTON" && target.getAttribute("role") !== "radio") return;
      e.preventDefault();
      validateRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [phase]);

  // A reload or a closed tab asks first while the test runs.
  useEffect(() => {
    if (phase !== "running") return undefined;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onPop = () => {
      guardRef.current = false;
      setConfirmOpen(true);
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("popstate", onPop);
    };
  }, [phase]);

  // Back: a history entry of our own (same address) in front of the page.
  // Back uses it up and opens the quit confirmation (above); keeping going
  // puts it back. A reload on that entry finds it already there.
  useEffect(() => {
    if (phase !== "running" || confirmOpen || guardRef.current) return;
    if (guardRef.current === null && window.history.state?.examGuard) {
      guardRef.current = true;
      return;
    }
    window.history.pushState({ ...window.history.state, examGuard: true }, "");
    guardRef.current = true;
  }, [phase, confirmOpen]);

  // Ended: the guard's entry goes, so Back leaves at once.
  useEffect(() => {
    if (phase !== "review" || !guardRef.current) return;
    guardRef.current = false;
    if (window.history.state?.examGuard) window.history.back();
  }, [phase]);

  // After "stuck": rebuild the test from the server, where it really is.
  const retryStuck = async () => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    try {
      await resumeOnce();
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const pick = (it, answer) => {
    setChoices((c) => ({ ...c, [keyOf(it.exerciseId, it.questionIndex)]: answer }));
  };

  if (phase === "loading" || phase === "finishing" || timeUp) {
    return (
      <PlainLayer section={section}>
        <p role="status" className="text-body text-exam-ink-2">
          {t(phase === "loading" ? "examMode.page.loading" : "examMode.page.finishing")}
        </p>
      </PlainLayer>
    );
  }

  if (phase === "review") {
    return (
      <PlainLayer section={section}>
        <ExamReview result={result} />
        <BackLink section={section} className="mt-8" />
      </PlainLayer>
    );
  }

  if (phase === "error") {
    const retry = () => {
      if (failure === "completeFailed") {
        finish();
        return;
      }
      setPhase("loading");
      setAttempt((a) => a + 1);
    };
    return (
      <PlainLayer section={section}>
        <p role="alert" className="text-body text-exam-ink">
          {t(`examMode.page.${failure}`)}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          {failure !== "notFound" && (
            <button type="button" onClick={retry} className={PRIMARY}>
              {t("examMode.page.retry")}
            </button>
          )}
          <BackLink section={section} />
        </div>
      </PlainLayer>
    );
  }

  const { exercise, items } = current;
  const total = body.drawn?.length ?? 0;
  const oneQuestion = items.length === 1;
  const answerOf = (it) => choices[keyOf(it.exerciseId, it.questionIndex)] ?? "";

  // One question: its number, its text and its answers. The number is the
  // reading screen's focus target (an h2) or a recording's question (an h3).
  const question = (it, heading) => {
    const locked = it.index < position;
    return (
      <>
        {heading}
        <p lang="fr" className="mt-1 mb-3 text-body font-medium text-exam-ink">
          {it.question.prompt}
        </p>
        <AnswerChoices
          name={`q-${it.index}`}
          label={it.question.prompt}
          options={it.question.options ?? []}
          value={answerOf(it)}
          onChange={(answer) => pick(it, answer)}
          disabled={locked || sending}
          pageKeys={oneQuestion && !locked}
        />
      </>
    );
  };
  const number = (it) => t("examMode.page.questionHeading", { number: it.index + 1 });

  const content =
    section === "CO" ? (
      <div key={exercise.id}>
        <h2 ref={headingRef} tabIndex={-1} lang="fr" className="text-h4 text-exam-ink focus:outline-hidden">
          {exercise.title}
        </h2>
        {exercise.instructions_fr && (
          <p lang="fr" className="mt-1 text-small text-exam-ink-2">
            {exercise.instructions_fr}
          </p>
        )}
        <div className="mt-4">
          <PlayOnceAudio
            src={exercise.content?.audio_url ?? ""}
            played={wasPlayed(playedKey(sessionId, exercise.id))}
            onStarted={() => markPlayed(playedKey(sessionId, exercise.id))}
            resumeFrom={audioAt[exercise.id] ?? null}
            onProgress={(seconds) => {
              audioAtRef.current[exercise.id] = seconds;
            }}
            onEnded={() => {
              delete audioAtRef.current[exercise.id];
            }}
            hold={pauseBusy}
          />
        </div>
        <ol className="mt-6 grid gap-6">
          {items.map((it) => (
            <li key={it.index}>
              {question(it, <h3 className="text-small font-semibold text-exam-ink-2">{number(it)}</h3>)}
            </li>
          ))}
        </ol>
      </div>
    ) : (
      <div className="grid gap-6 md:grid-cols-2">
        <section
          aria-label={t("examMode.page.document")}
          className="min-w-0 border-exam-line max-md:border-b max-md:pb-6 md:border-r md:pr-6"
        >
          <h2 lang="fr" className="text-h4 text-exam-ink">
            {exercise.title}
          </h2>
          {exercise.instructions_fr && (
            <p lang="fr" className="mt-1 text-small text-exam-ink-2">
              {exercise.instructions_fr}
            </p>
          )}
          <p lang="fr" className="mt-4 whitespace-pre-line break-words text-body text-exam-ink">
            {exercise.content?.text_fr}
          </p>
        </section>
        <div className="min-w-0">
          {question(
            items[0],
            <h2
              ref={headingRef}
              tabIndex={-1}
              className="text-small font-semibold text-exam-ink-2 focus:outline-hidden"
            >
              {number(items[0])}
            </h2>,
          )}
        </div>
      </div>
    );

  return (
    <ExamFrame
      section={section}
      counter={{ current: items[0].index + 1, total }}
      secondsLeft={clock.seconds}
      clockMode={clock.mode}
      paused={clock.paused}
      onPause={() => changeClock(true)}
      onUnpause={() => changeClock(false)}
      pauseBusy={pauseBusy}
      pauseButtonRef={pauseButtonRef}
      onQuit={finish}
      confirmOpen={confirmOpen}
      onConfirmOpenChange={setConfirmOpen}
      contentRef={contentRef}
      footer={
        <button type="button" onClick={validate} disabled={!canValidate} className={PRIMARY}>
          {t("examMode.page.validate")}
        </button>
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
          {t(`examMode.page.${screenError}`)}
        </p>
      )}
      {screenError === "stuck" && (
        <button type="button" onClick={retryStuck} disabled={sending} className={cx(SECONDARY, "mt-3")}>
          {t("examMode.page.retry")}
        </button>
      )}
    </ExamFrame>
  );
}

// The exam's plain layer for what is not a question: loading, the end, an
// error and the review. Over the menu as the frame is.
function PlainLayer({ section, children }) {
  const { t } = useTranslation();
  return (
    <div className="fixed inset-0 z-45 overflow-y-auto bg-exam-frame text-exam-ink">
      <header className="border-b border-exam-line bg-exam-pane px-4 py-3">
        <h1 className="mx-auto max-w-3xl text-h4 text-exam-ink">
          {t("examMode.frame.topBar", { section: t(`examPrep.sections.${section}.name`) })}
        </h1>
      </header>
      <div className="px-4 py-4">
        <div className="mx-auto max-w-3xl rounded-lg border border-exam-line bg-exam-pane p-4 sm:p-6">
          {children}
        </div>
      </div>
    </div>
  );
}

function BackLink({ section, className }) {
  const { t } = useTranslation();
  return (
    <Link to={`/exam-prep/${section}`} className={cx(SECONDARY, "no-underline", className)}>
      {t("examMode.page.back")}
    </Link>
  );
}
