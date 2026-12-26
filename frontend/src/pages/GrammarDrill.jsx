import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { completeGrammarSession, getGrammarSession, startGrammarSession } from "../api/grammar";
import { useToast } from "../contexts/ToastContext";
import { markActivity, clearActivity } from "../hooks/useResumeSession";
import { useReopenedSession } from "../hooks/useReopenedSession";
import { holdSession } from "../lib/heldSession";
import { GrammarQuestion } from "../components/grammar/GrammarQuestion";
import { ProgressBar } from "../components/ui/ProgressBar";
import { PageState } from "../components/patterns";
import {
  ExerciseBar,
  ExerciseCard,
  ExerciseEnd,
  focusExerciseCard,
  EXERCISE_ACTION,
  EXERCISE_BODY,
  EXERCISE_PAGE,
} from "../components/patterns/exercise";

/*
 * A grammar drill (/grammar/drill/:sessionId), on the Exercise pattern: one
 * item at a time. The topic page starts the session and hands its items over
 * (lib/heldSession); any later opening of the address, a reload too, reads the
 * session from the server and goes on at the first item without an answer. A
 * finished session shows its result. Each item is a GrammarQuestion
 * (components/grammar), which sends the answer and shows the verdict. The end
 * shows the score and the topic's mastery, and Again starts a new drill of the
 * same topic in place.
 */

const isTextItem = (item) => item?.type !== "mcq";

/*
 * Each session is one mount of DrillRound, keyed by its id: Again starts a
 * new session, stores it and moves to its address in place of the finished
 * one (back does not replay it), so the new round starts clean. The round
 * Again began hands focus to its card once it shows.
 */
export default function GrammarDrill() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const [startedHere, setStartedHere] = useState(null);
  const onStarted = useCallback(
    (id) => {
      setStartedHere(String(id));
      navigate(`/grammar/drill/${id}`, { replace: true });
    },
    [navigate],
  );
  return (
    <DrillSession
      key={sessionId}
      sessionId={sessionId}
      again={startedHere === sessionId}
      onStarted={onStarted}
    />
  );
}

function DrillPage({ title, done = 0, total = 0, backTo, children }) {
  return (
    <div className={EXERCISE_PAGE}>
      <ExerciseBar title={title} done={done} total={total} backTo={backTo} />
      <div className={EXERCISE_BODY}>{children}</div>
    </div>
  );
}

// Shows the session once it is here: the one just started, or the server's.
function DrillSession({ sessionId, again, onStarted }) {
  const { t } = useTranslation();
  const cardId = useId();
  const { status, data, turn, reload } = useReopenedSession("grammar", sessionId, getGrammarSession);

  // Retry goes away as it is pressed: the card holds focus until the drill shows.
  useEffect(() => {
    if (turn > 0 && status !== "ready") focusExerciseCard();
  }, [turn, status]);

  if (status === "ready" || status === "old") {
    return (
      <DrillRound
        key={turn}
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
    <DrillPage title={t("grammar.drill.title")} backTo="/grammar">
      <ExerciseCard labelledBy={cardId}>
        {status === "loading" && (
          <PageState kind="loading" on="panel" id={cardId} message={t("grammar.drill.loading")} />
        )}
        {status === "failed" && (
          <PageState kind="error" on="panel" id={cardId} message={t("grammar.drill.loadError")} onRetry={reload} />
        )}
        {status === "gone" && <DrillGone id={cardId} />}
      </ExerciseCard>
    </DrillPage>
  );
}

function DrillGone({ id }) {
  const { t } = useTranslation();
  return (
    <PageState
      kind="empty"
      on="panel"
      id={id}
      message={t("grammar.drill.expired")}
      action={
        <Link to="/grammar" className={EXERCISE_ACTION.secondary}>
          {t("grammar.drill.backToGrammar")}
        </Link>
      }
    />
  );
}

/*
 * One session on screen. `data` is the start's reply or the server's copy, whose
 * items hold their `answer` once they have one; `old` is a session the server
 * can no longer show, for which only a new start is offered.
 */
function DrillRound({ sessionId, data, old, again, onStarted, onOver }) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const cardId = useId();
  const finished = Boolean(data.completed);
  const items = useMemo(() => data.items ?? [], [data]);

  // Past the last item when each has its answer: only the end is left to save.
  const [idx, setIdx] = useState(data.position === null ? items.length : (data.position ?? 0));
  const [answered, setAnswered] = useState(() => items.filter((i) => i.answer).length);
  const [score, setScore] = useState(data.score ?? 0);
  const [expired, setExpired] = useState(false);     // the server does not know this session
  const [completing, setCompleting] = useState(false);
  const [completeFailed, setCompleteFailed] = useState(false);
  const [summary, setSummary] = useState(finished ? data.result : null);
  const [starting, setStarting] = useState(false);   // Again: a new session is on its way
  const [startFailed, setStartFailed] = useState(false);

  // False once the round is gone: a result that comes back after that is dropped.
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // Asks the card to take focus after the next render: after a Next, the end,
  // a Retry or a new round, each of which removes the control that had focus.
  // A new text item's field takes focus itself instead.
  const [cardFocus, setCardFocus] = useState(0);
  const focusCard = useCallback(() => setCardFocus((n) => n + 1), []);
  useEffect(() => {
    if (cardFocus) focusExerciseCard();
  }, [cardFocus]);

  const topic = data.topic;
  const total = items.length;
  const item = items[idx];
  const nextIdx = items.findIndex((it, i) => i > idx && !it.answer);
  const backTo = topic?.slug ? `/grammar/topics/${topic.slug}` : "/grammar";

  useEffect(() => {
    if (finished || old) return;
    markActivity(`Grammar drill: ${data.topic?.title || "in progress"}`, `/grammar/drill/${sessionId}`);
  }, [data, finished, old, sessionId]);

  // A round begun by Again or Retry: its button is gone, and the card is on
  // screen. A text item's field takes focus itself.
  const typesFirst = Boolean(item) && isTextItem(item);
  const typesFirstRef = useRef(typesFirst);
  useEffect(() => {
    if (again && !typesFirstRef.current) focusExerciseCard();
  }, [again]);

  const onAnswered = useCallback(({ correct }) => {
    setAnswered((n) => n + 1);
    if (correct) setScore((s) => s + 1);
  }, []);
  const onRefused = useCallback(() => setAnswered((n) => n + 1), []);
  const onGone = useCallback(() => {
    setExpired(true);
    focusCard();
  }, [focusCard]);

  const complete = useCallback(async () => {
    setCompleteFailed(false);
    setCompleting(true);
    try {
      const res = await completeGrammarSession(sessionId);
      if (!aliveRef.current) return;
      setSummary(res.data);
      setCompleting(false);
      clearActivity();
      if (res.data.xp_earned) showToast(t("grammar.drill.xp", { xp: res.data.xp_earned }), "success");
      focusCard();
    } catch (err) {
      if (!aliveRef.current) return;
      // Every item was removed since the start: a new drill is offered.
      if (err?.response?.status === 410) {
        onOver();
        return;
      }
      setCompleteFailed(true);
      setCompleting(false);
      focusCard();
    }
  }, [sessionId, showToast, focusCard, onOver, t]);

  const handleNext = useCallback(() => {
    if (nextIdx >= 0) {
      setIdx(nextIdx);
      if (!isTextItem(items[nextIdx])) focusCard();
    } else {
      complete();
    }
  }, [items, nextIdx, complete, focusCard]);

  // Again: a new session of the same topic, as the topic page starts one.
  const startAgain = useCallback(async () => {
    setStartFailed(false);
    setStarting(true);
    focusCard();
    try {
      const res = await startGrammarSession({ topicId: topic?.id, mode: data.mode ?? "drill" });
      if (!aliveRef.current) return;
      holdSession("grammar", res.data);
      onStarted(res.data.session_id);
    } catch {
      if (!aliveRef.current) return;
      setStartFailed(true);
      setStarting(false);
      focusCard();
    }
  }, [topic, data.mode, onStarted, focusCard]);

  if (expired) {
    return (
      <DrillPage title={t("grammar.drill.title")} backTo={backTo}>
        <ExerciseCard labelledBy={cardId}>
          <DrillGone id={cardId} />
        </ExerciseCard>
      </DrillPage>
    );
  }

  const page = (children) => (
    <DrillPage
      title={topic?.title ?? t("grammar.drill.title")}
      done={summary?.total ?? answered}
      total={summary?.total ?? total}
      backTo={backTo}
    >
      {children}
    </DrillPage>
  );

  if (starting || startFailed) {
    return page(
      <ExerciseCard labelledBy={cardId}>
        {starting ? (
          <PageState kind="loading" on="panel" id={cardId} message={t("grammar.drill.starting")} />
        ) : (
          <PageState kind="error" on="panel" id={cardId} message={t("grammar.drill.againError")} onRetry={startAgain} />
        )}
      </ExerciseCard>,
    );
  }

  // The end: the score, then the topic's mastery and what it means.
  if (summary) {
    const right = summary.score ?? score;
    const count = summary.total ?? total;
    const line =
      summary.new_status === "mastered"
        ? t("grammar.drill.mastered")
        : summary.mastery_delta > 0
          ? t("grammar.drill.climbed", { delta: summary.mastery_delta })
          : t("grammar.drill.repeat");
    return page(
      <ExerciseEnd
        right={right}
        total={count}
        review={count - right}
        onAgain={startAgain}
        backTo={backTo}
        backLabel={topic ? t("grammar.drill.backToTopic") : t("grammar.drill.backToGrammar")}
      >
        {summary.mastery_after != null && (
          <div className="mx-auto max-w-sm">
            <p className="m-0 mb-2 flex items-baseline justify-between text-small">
              <span className="text-fg-2">{t("grammar.drill.mastery")}</span>
              <span className="font-semibold text-fg tabular-nums">
                {t("grammar.drill.masteryValue", { percent: Math.round(summary.mastery_after) })}
              </span>
            </p>
            <ProgressBar value={summary.mastery_after / 100} label={t("grammar.drill.mastery")} />
          </div>
        )}
        <p className="m-0 mx-auto mt-4 max-w-md text-body text-fg-2">{line}</p>
      </ExerciseEnd>,
    );
  }

  if (completing || completeFailed) {
    return page(
      <ExerciseCard labelledBy={cardId}>
        {completing ? (
          <PageState kind="loading" on="panel" id={cardId} message={t("grammar.drill.finishing")} />
        ) : (
          <PageState kind="error" on="panel" id={cardId} message={t("grammar.drill.completeError")} onRetry={complete} />
        )}
      </ExerciseCard>,
    );
  }

  // Nothing left to answer: a session that cannot be shown again, or one whose
  // every item has its answer and whose end was not saved yet.
  if (!item) {
    return page(
      <ExerciseCard labelledBy={cardId}>
        <PageState
          kind="empty"
          on="panel"
          id={cardId}
          message={old ? t("grammar.drill.old") : t("grammar.drill.allAnswered")}
          action={
            <button type="button" onClick={old ? startAgain : complete} className={EXERCISE_ACTION.primary}>
              {old ? t("grammar.drill.startNew") : t("grammar.drill.seeResults")}
            </button>
          }
        />
      </ExerciseCard>,
    );
  }

  return page(
    <GrammarQuestion
      key={item.id}
      sessionId={sessionId}
      item={item}
      top={topic?.cefr_level}
      last={nextIdx < 0}
      onAnswered={onAnswered}
      onRefused={onRefused}
      onNext={handleNext}
      onOver={onOver}
      onGone={onGone}
    />,
  );
}
