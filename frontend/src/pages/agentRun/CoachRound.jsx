import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import ReactMarkdown from "react-markdown";
import { useToast } from "../../contexts/ToastContext";
import { GrammarQuestion } from "../../components/grammar/GrammarQuestion";
import { Button, cx } from "../../components/ui";
import { PageState } from "../../components/patterns";
import { EXERCISE_ACTION, ExerciseCard, focusExerciseCard } from "../../components/patterns/exercise";
import { TypingIndicator } from "../assistant/Message";
import { CoachPlan, OtherPoints } from "./CoachPlan";

/*
 * What stands under the thread of a led session, one at a time: the coach is
 * writing, the practice button after an explanation, the round's questions,
 * or its end. Each takes the focus as it comes, since the control that led to
 * it is gone; never on the page's first load, where the plan shows.
 */
// The step goes to the top of the thread, so that it shows above the composer.
// After the focus, which only brings an edge of it into view.
function showStep(ref) {
  ref.current?.scrollIntoView({ block: "start" });
}

export function CoachPlace({ coach, agentName, onVerdict }) {
  const { session, turn, busy, held, failed, practise, change, retry } = coach;
  const { t } = useTranslation();
  const placeRef = useRef(null);
  const onStep = useCallback(() => showStep(placeRef), []);
  let place;
  if (busy) place = <Writing />;
  else if (session?.round && !session.round.completed) {
    place = <CoachRound key={turn} coach={coach} agentName={agentName} onVerdict={onVerdict} onStep={onStep} />;
  } else if (session?.round) {
    place = <CoachEnd key={turn} session={session} held={held} onMore={practise} onChange={change} onStep={onStep} />;
  } else if (session?.topic) place = <Practise key={turn} held={held} onPractise={practise} />;
  // A check whose every question was removed: the points are there all the same.
  else if (session?.next?.point) place = <CoachPlan plan={{ ...session.next, check: false }} onStart={change} busy={held} />;
  return (
    <div ref={placeRef} className="scroll-mt-2 pb-4">
      {place}
      {failed && <PageState kind="error" message={t("coach.error")} onRetry={retry} className="mt-4" />}
    </div>
  );
}

function Writing() {
  const ref = useRef(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} tabIndex={-1} role="status" className="focus:outline-hidden">
      <TypingIndicator />
    </div>
  );
}

function Practise({ held, onPractise }) {
  const { t } = useTranslation();
  const ref = useRef(null);
  // The explanation above is what to read now: the page stays at its start.
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <button ref={ref} type="button" onClick={onPractise}
      aria-disabled={held || undefined}
      className={cx(EXERCISE_ACTION.primary, "aria-disabled:cursor-not-allowed aria-disabled:opacity-50")}
    >
      {t("coach.practise")}
    </button>
  );
}

/*
 * The open round: its questions one at a time, from the first without an
 * answer. A wrong answer shows its verdict at once; the coach's own sentence
 * about it joins when it comes, and nothing is said when it does not.
 * `onVerdict(shown)`: from the moment an answer is sent until the learner goes
 * on, the next question may be open on the server but is not on screen yet.
 */
function CoachRound({ coach, agentName, onVerdict, onStep }) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const { session, refresh, finish, reason } = coach;
  const { round } = session;
  const { items } = round;
  const cardId = useId();
  const [idx, setIdx] = useState(round.position ?? items.length);
  const [reasons, setReasons] = useState({});
  const [saving, setSaving] = useState(null); // null, "saving" or "failed"
  const [verdict, setVerdict] = useState(null); // the question whose verdict shows
  const [unread, setUnread] = useState(false); // the session could not be read again
  const item = items[idx];
  const nextIdx = items.findIndex((it, i) => i > idx && !it.answer);

  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      onVerdict(false);
    };
  }, [onVerdict]);

  // The card takes the focus as it comes; a question to type has its field focused.
  const typed = Boolean(item) && item.type !== "mcq";
  useEffect(() => {
    if (!typed || saving) focusExerciseCard();
  }, [idx, typed, saving, unread]);
  useEffect(() => {
    onStep();
  }, [idx, verdict, saving, unread, onStep]);
  // The reason makes the card longer. A learner who went elsewhere meanwhile, to the
  // message field say, stays there.
  const cardRef = useRef(null);
  useEffect(() => {
    if (cardRef.current?.contains(document.activeElement)) onStep();
  }, [reasons, onStep]);

  const readAgain = useCallback(async () => {
    setUnread(false);
    try {
      await refresh();
    } catch {
      if (aliveRef.current) setUnread(true);
    }
  }, [refresh]);

  const onAnswered = useCallback(async ({ correct, given }) => {
    setVerdict(item.id);
    if (correct || !given) return;
    const said = await reason(item.id, () => aliveRef.current);
    if (said && aliveRef.current) setReasons((now) => ({ ...now, [item.id]: said }));
  }, [item, reason]);
  const onAnswering = useCallback(() => onVerdict(true), [onVerdict]);
  const onRefused = useCallback(() => {}, []);

  const save = useCallback(async () => {
    setSaving("saving");
    try {
      const xp = await finish();
      if (xp && aliveRef.current) showToast(t("grammar.drill.xp", { xp }), "success");
    } catch {
      if (aliveRef.current) setSaving("failed");
    }
  }, [finish, showToast, t]);

  const onNext = useCallback(() => {
    onVerdict(false);
    if (nextIdx >= 0) setIdx(nextIdx);
    else save();
  }, [nextIdx, onVerdict, save]);

  if (saving || unread || !item) {
    let state = { kind: "empty", message: t("grammar.drill.allAnswered") };
    if (unread) state = { kind: "error", message: t("coach.error"), onRetry: readAgain };
    else if (saving === "saving") state = { kind: "loading", message: t("grammar.drill.finishing") };
    else if (saving) state = { kind: "error", message: t("grammar.drill.completeError"), onRetry: save };
    else state.action = <Button onClick={save}>{t("grammar.drill.seeResults")}</Button>;
    return (
      <ExerciseCard labelledBy={cardId}>
        <PageState on="panel" id={cardId} {...state} />
      </ExerciseCard>
    );
  }
  return (
    <div ref={cardRef}>
      <GrammarQuestion
        key={item.id}
        className="py-6! sm:py-8!"
        sessionId={round.session_id}
        item={item}
        top={t("coach.question", { number: idx + 1, total: items.length })}
        last={nextIdx < 0}
        skippable
        onAnswering={onAnswering}
        onAnswered={onAnswered}
        onRefused={onRefused}
        onNext={onNext}
        onOver={readAgain}
        onGone={readAgain}
      >
        {/* On the page before its text comes, so it is read out. */}
        <div role="status" data-coach-reason="" className="mx-auto max-w-md text-body text-fg [&_p]:m-0">
          {reasons[item.id] && (
            <div className="mt-4 border-t border-(--glass-edge) pt-4">
              <p className="mb-1 text-caption font-semibold text-fg-2">{agentName}</p>
              <ReactMarkdown>{reasons[item.id]}</ReactMarkdown>
            </div>
          )}
        </div>
      </GrammarQuestion>
    </div>
  );
}

/* The answers to look at again: each question and its right answer. */
function LookAgain({ items, className }) {
  const { t } = useTranslation();
  const titleId = useId();
  return (
    <div className={className}>
      <h3 id={titleId} className="m-0 text-small font-semibold text-fg-2">{t("coach.lookAgain")}</h3>
      <ul aria-labelledby={titleId} className="m-0 mt-2 list-none space-y-3 p-0">
        {items.map((item) => (
          <li key={item.id} className="text-body break-words text-fg">
            {item.prompt}
            <span className="block font-semibold text-ok">
              <span className="sr-only">{t("exercise.feedback.expected")} </span>
              {item.answer.correct_answer}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/*
 * The end of a round: the score, what to look at again, and what comes next.
 * After the check the point it found comes right under the score, before the
 * answers, of which there can be eight.
 */
function CoachEnd({ session, held, onMore, onChange, onStep }) {
  const { t } = useTranslation();
  const titleId = useId();
  const { round, topic, next } = session;
  const { score, total } = round.result;
  const wrong = round.items.filter((item) => item.answer && !item.answer.correct);
  const points = next?.point ? [next.point, ...next.others] : [];
  const stop = (
    <Button asChild variant="secondary" className="order-last">
      <Link to="/agents">{t("coach.stop")}</Link>
    </Button>
  );
  useEffect(() => {
    focusExerciseCard();
    onStep();
  }, [onStep]);

  return (
    <div className="mx-auto w-full max-w-[560px] space-y-4">
      <ExerciseCard labelledBy={titleId} className="py-6! text-left! sm:py-8!">
        <h2 id={titleId} className="m-0 text-h2 text-fg">
          {t("exercise.end.right", { count: score, total })}
        </h2>
        {score === total && (
          <p className="m-0 mt-2 text-body text-fg-2">{topic ? t("coach.allRight") : t("coach.noWeakPoint")}</p>
        )}
        {topic && wrong.length > 0 && <LookAgain items={wrong} className="mt-5" />}
        {topic && (
          <OtherPoints points={points.slice(0, 3)} onPick={onChange} busy={held}>
            <Button onClick={onMore} aria-disabled={held || undefined}>{t("coach.more")}</Button>
            {stop}
          </OtherPoints>
        )}
        {!topic && <div className="mt-5 flex">{stop}</div>}
      </ExerciseCard>
      {!topic && next?.point && <CoachPlan plan={{ ...next, check: false }} onStart={onChange} busy={held} />}
      {!topic && wrong.length > 0 && <LookAgain items={wrong} className="glass rounded-panel p-5 sm:p-6" />}
    </div>
  );
}

export default CoachPlace;
