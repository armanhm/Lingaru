import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { submitGrammarAnswer } from "../../api/grammar";
import { FOCUS_SKIP_TARGET } from "../shell/surfaceContext";
import { Button, Field, Input, cx } from "../ui";
import { PageState } from "../patterns";
import {
  AnswerButtons,
  ExerciseCard,
  ExerciseFeedback,
  useExerciseKeys,
  focusExerciseCard,
  EXERCISE_ACTION,
} from "../patterns/exercise";

/*
 * One question of a grammar session, for the drill page and for a round of the
 * grammar coach. A choice question is answered with the answer buttons under
 * the card (keys 1 to 4), the others in a field in the card. The answer goes to
 * the server, which checks it (the check Today uses) and records it; the
 * verdict shows when its reply is in, with a button to go on (Enter or Space).
 *
 * The page keys it by the question, so each starts clean. It hears:
 * - `onAnswering()` as an answer is sent (optional);
 * - `onAnswered({ correct, given, expected, why, ... })` with the verdict;
 * - `onRefused()` when the server cannot check this question: it is skipped;
 * - `onNext()` when the learner goes on;
 * - `onOver()` when the session was finished elsewhere, and `onGone()` when the
 *   server does not know it.
 * `last` names the button after the verdict, `top` is the line above the
 * question. `skippable` offers "I don't know", which sends an empty answer.
 * `children` stand under the verdict; `className` goes to the card.
 */

// The least time between an answer and its verdict, so the learner sees what
// they chose before the result lands. The server's reply is usually in by then.
const FEEDBACK_DELAY = 350;
// How long the learner waits before a line says the answer is being checked.
const SLOW_AFTER = 1000;
// The server refuses a longer answer (grading.MAX_ANSWER_LENGTH).
const MAX_ANSWER_LENGTH = 2000;

export function GrammarQuestion({
  sessionId,
  item,
  top,
  last,
  skippable = false,
  onAnswering,
  onAnswered,
  onRefused,
  onNext,
  onOver,
  onGone,
  className,
  children,
}) {
  const { t } = useTranslation();
  const cardId = useId();
  const [text, setText] = useState("");
  const [locked, setLocked] = useState(false);       // answered: the verdict is coming or shown
  const [feedback, setFeedback] = useState(null);    // { correct, given, repeat, spelling, expected, why }
  const [unsent, setUnsent] = useState(null);        // an answer that could not be sent, for Retry
  const [refused, setRefused] = useState(false);     // the server cannot check this item: go on without it
  const [slow, setSlow] = useState(false);           // the reply takes long enough to say so

  // One answer per item: a second press before the verdict shows is ignored.
  const answeringRef = useRef(false);
  // False once the question is gone: a timer or a result that comes back
  // after that is dropped.
  const aliveRef = useRef(true);
  const timerRef = useRef(null);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      clearTimeout(timerRef.current);
    };
  }, []);

  // Asks the card to take focus after the next render: after an answer and its
  // verdict, which each remove the control that had focus. The verdict can be
  // late: a learner who went to another control meanwhile (the message field of
  // the coach) stays there.
  const [cardFocus, setCardFocus] = useState(0);
  const focusCard = useCallback(() => setCardFocus((n) => n + 1), []);
  useEffect(() => {
    if (cardFocus) focusExerciseCard();
  }, [cardFocus]);

  const answer = useCallback(
    async (given) => {
      if (answeringRef.current) return;
      answeringRef.current = true;
      setLocked(true);
      setUnsent(null);
      onAnswering?.();
      // The control just used is disabled or gone until the verdict.
      focusCard();
      const pause = new Promise((resolve) => {
        timerRef.current = setTimeout(resolve, FEEDBACK_DELAY);
      });
      try {
        const [res] = await Promise.all([submitGrammarAnswer(sessionId, item.id, given), pause]);
        if (!aliveRef.current) return;
        const { correct, spelling, correct_answer: expected, explanation: why, already_answered: repeat } = res.data;
        const verdict = {
          correct,
          spelling,
          repeat,
          // Answered already, in another tab say: the first answer counts, so it shows.
          given: (repeat ? res.data.user_answer : given).trim(),
          expected: expected ?? item.correct_answer,
          why: why ?? item.explanation,
        };
        setFeedback(verdict);
        onAnswered(verdict);
      } catch (err) {
        if (!aliveRef.current) return;
        // Refused: asking again cannot help. The session was finished elsewhere
        // (its result shows), it is gone, or this item is skipped (it is gone,
        // say). Anything else, a timeout included, can be sent again, and
        // counts once.
        const { status, data: body } = err?.response ?? {};
        if (body?.code === "session_over") {
          onOver();
          return;
        }
        if (![400, 404].includes(status)) setUnsent(given);
        else if (body?.code === "session_not_found") onGone();
        else {
          setRefused(true);
          onRefused();
        }
        answeringRef.current = false;
      }
      const at = document.activeElement;
      if (!at || at === document.body || document.getElementById(FOCUS_SKIP_TARGET)?.contains(at)) focusCard();
    },
    [item, sessionId, focusCard, onAnswering, onAnswered, onRefused, onOver, onGone],
  );

  const waiting = locked && !feedback && unsent === null && !refused;
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [waiting]);

  const submitText = (e) => {
    e.preventDefault();
    if (text.trim()) answer(text);
  };

  // While the verdict (or a refusal) shows, Enter or Space goes on (Escape is the bar's,
  // the digits the answer buttons').
  const keys = useMemo(() => {
    if (!feedback && !refused) return {};
    const next = (e) => {
      e.preventDefault();
      onNext();
    };
    return { Enter: next, " ": next };
  }, [feedback, refused, onNext]);
  useExerciseKeys({ bindings: keys });

  const choice = item.type === "mcq";
  const open = !feedback && !refused && unsent === null;  // to answer, or being checked
  const nextButton = (
    <div className="mt-6">
      <button type="button" onClick={onNext} className={EXERCISE_ACTION.primary}>
        {last ? t("grammar.drill.seeResults") : t("grammar.drill.next")}
      </button>
    </div>
  );

  return (
    <>
      <ExerciseCard labelledBy={cardId} className={className}>
        {top && <p className="m-0 mb-2 text-small text-fg-2">{top}</p>}
        <h2 id={cardId} className="m-0 text-h3 break-words text-fg">
          {item.prompt}
        </h2>

        {!choice && open && (
          <form onSubmit={submitText} className="mx-auto mt-8 max-w-sm">
            <div className="text-left">
              <Field label={t(`grammar.drill.label.${item.type}`, { defaultValue: t("grammar.drill.label.default") })}>
                <Input
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={t("grammar.drill.placeholder")}
                  disabled={locked}
                  maxLength={MAX_ANSWER_LENGTH}
                  autoFocus
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                />
              </Field>
            </div>
            <button
              type="submit"
              disabled={!text.trim() || locked}
              className={cx(EXERCISE_ACTION.primary, "mt-4 w-full disabled:cursor-not-allowed disabled:opacity-50")}
            >
              {t("grammar.drill.check")}
            </button>
          </form>
        )}

        {/* On the page before its text comes, so it is read out. */}
        {open && (
          <p role="status" className={cx("m-0 text-small text-fg-2", slow && "mt-4")}>
            {slow ? t("grammar.drill.checking") : ""}
          </p>
        )}

        {unsent !== null && (
          <div className="mt-6">
            <PageState
              kind="error"
              on="panel"
              message={t("grammar.drill.answerError")}
              onRetry={() => answer(unsent)}
            />
          </div>
        )}

        {refused && (
          <>
            <p role="alert" className="m-0 mt-6 text-body text-fg">
              {t("grammar.drill.refused")}
            </p>
            {nextButton}
          </>
        )}

        {feedback && (
          <>
            <ExerciseFeedback
              correct={feedback.correct}
              given={feedback.given}
              noAnswer={!feedback.given}
              repeat={feedback.repeat}
              spelling={feedback.spelling}
              expected={feedback.expected}
              why={feedback.why}
            />
            {children}
            {nextButton}
          </>
        )}
      </ExerciseCard>

      {choice && !refused && unsent === null && (
        // Held to the card's width, so a long option wraps.
        <div className="mx-auto w-full max-w-xl">
          <AnswerButtons
            label={t("grammar.drill.choices")}
            disabled={locked}
            options={(item.options ?? []).map((option, i) => ({
              key: `${i}-${option}`,
              label: option,
              tone: "neutral",
              onChoose: () => answer(option),
            }))}
          />
        </div>
      )}

      {skippable && open && (
        <div className="mt-4 text-center">
          <Button variant="secondary" disabled={locked} onClick={() => answer("")}>
            {t("coach.dontKnow")}
          </Button>
        </div>
      )}
    </>
  );
}

export default GrammarQuestion;
