import { useEffect, useState, useCallback, useRef, useId, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { getFlashcards } from "../api/progress";
import { Flashcard } from "../components/flashcards/Flashcard";
import { FlashcardsEnd } from "../components/flashcards/FlashcardsEnd";
import { FLY_DURATION, RATINGS } from "../components/flashcards/ratings";
import { useAuth } from "../contexts/AuthContext";
import { cx } from "../components/ui";
import { useFlashcardOutbox } from "../hooks/useFlashcardOutbox";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { markActivity, clearActivity } from "../hooks/useResumeSession";
import { answerCard, cardsLeftText, newRound, roundCounts, takeBack } from "../lib/flashcardRound";
import { PageState } from "../components/patterns";
import {
  ExerciseBar,
  ExerciseCard,
  AnswerButtons,
  useExerciseKeys,
  focusExerciseCard,
  EXERCISE_BODY,
  EXERCISE_PAGE,
} from "../components/patterns/exercise";
import { serverText } from "../lib/serverText";

/*
 * Flashcards (/practice/srs), on the Exercise pattern: today's cards one at a
 * time, reviews first, then a few new words. The answer is shown on request
 * (the button, Space or Enter), then rated Again, Hard or I knew it with the
 * buttons, keys 1 to 3, the arrows (left, down, right) or a swipe of the card
 * in the same directions. A card marked Again comes back at the end.
 *
 * Each answer goes to the outbox (lib/flashcardOutbox.js), which keeps it on
 * the device until the server has it: the learner never waits for a send, and
 * leaving at any point, or losing the connection, loses nothing. Undo (the
 * button or U) takes the last answer back until the next one, on the last
 * screen too.
 */

const BACK_TO = "/practice";
const HERE = "/practice/srs";

// How many "a few more" brings.
const MORE = 10;

export default function SRSReview() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { outbox, waiting, refused, undoRefused } = useFlashcardOutbox();
  const lessMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const frontId = useId();
  const lineId = useId();
  // What is asked of the server: the day, or `more` cards beyond it.
  const [request, setRequest] = useState({ more: 0 });
  const [status, setStatus] = useState("loading");   // loading, error or ready
  const [error, setError] = useState(null);          // the server's own words, if any
  const [round, setRound] = useState(() => newRound([], { reviews: 0 }));
  const [plan, setPlan] = useState(null);            // of the day, once the round is over
  const [last, setLast] = useState(null);            // the answer Undo takes back: { ref, item }
  const [showAnswer, setShowAnswer] = useState(false);
  const [said, setSaid] = useState("");              // for screen readers
  const [leaving, setLeaving] = useState(null);      // the direction the rated card flies off in
  const exitRef = useRef(null);   // the timer that brings the next card
  // Set by the first step the learner takes; from then on each step hands
  // focus to the card, as the control that had it is gone.
  const steppedRef = useRef(false);
  // Set when the round was over while answers still waited, so that the plan
  // is read again once they are sent, also when no card was played.
  const waitedRef = useRef(false);

  const counts = useMemo(() => roundCounts(round), [round]);
  const item = round.items[round.pos];
  const ended = status === "ready" && !item;
  const played = round.items.length > 0;

  /* ── loading ────────────────────────────────── */
  // Answers of an earlier visit go first, so the server's plan knows them; a
  // card whose answer still waits is left out.
  useEffect(() => {
    let live = true;
    waitedRef.current = false;
    // What was refused before was said with the round before.
    outbox.clearRefused();
    outbox
      .flush()
      .then(() => getFlashcards(request.more ? { more: request.more } : {}))
      .then(({ data }) => {
        if (!live) return;
        const next = newRound(data.cards, data.plan, outbox.waitingCards());
        setRound(next);
        setPlan(next.items.length ? null : data.plan);
        setShowAnswer(false);
        setStatus("ready");
        if (next.items.length) markActivity("Flashcard review in progress", HERE);
      })
      .catch((err) => {
        if (!live) return;
        setError(err.response?.data?.detail ?? null);
        setStatus("error");
      });
    return () => {
      live = false;
    };
  }, [request, outbox]);

  const ask = useCallback((more) => {
    steppedRef.current = true;
    setSaid("");
    setStatus("loading");
    setRequest({ more });
  }, []);

  // The round is over: once every answer is there, the server says how the
  // day stands (a phone and a computer share it). Without a connection the
  // last screen shows what this page knows, and this runs again when the
  // answers have gone out.
  useEffect(() => {
    if (!ended) return undefined;
    clearActivity();
    if (waiting) waitedRef.current = true;
    if (waiting || !(played || waitedRef.current)) return undefined;
    let live = true;
    outbox
      .flush()
      .then(() => getFlashcards())
      .then(({ data }) => {
        if (live && outbox.waitingCards().size === 0) setPlan(data.plan);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [ended, played, waiting, outbox]);

  // Each of these is a step that can take away the focused control, so the
  // card takes focus once a step was made: the reveal, the next card, the
  // end, an undo and the end of a load.
  useEffect(() => {
    if (steppedRef.current) focusExerciseCard();
  }, [showAnswer, round, status]);

  useEffect(() => () => clearTimeout(exitRef.current), []);

  /* ── answering ──────────────────────────────── */
  const rate = useCallback((dir) => {
    if (exitRef.current !== null || !item) return;
    const { rating } = RATINGS.find((r) => r.dir === dir);
    steppedRef.current = true;
    setLast({ ref: outbox.add({ cardId: item.card.id, rating }), item });
    setSaid("");
    setLeaving(dir);
    exitRef.current = setTimeout(() => {
      exitRef.current = null;
      setRound((now) => answerCard(now, rating));
      setPlan(null);
      setShowAnswer(false);
      setLeaving(null);
    }, lessMotion ? 0 : FLY_DURATION);
  }, [item, outbox, lessMotion]);

  const undo = useCallback(() => {
    if (!last || status === "loading") return;
    steppedRef.current = true;
    outbox.undo({ cardId: last.item.card.id, ref: last.ref });
    if (exitRef.current !== null) {
      // Still flying off: it simply stays, and takes the focus of the button.
      clearTimeout(exitRef.current);
      exitRef.current = null;
      focusExerciseCard();
    } else {
      setRound((now) => takeBack(now, last.item));
    }
    setLast(null);
    setPlan(null);
    setStatus("ready");
    setShowAnswer(true);
    setSaid(t("practice.srs.undone"));
    setLeaving(null);
  }, [last, status, outbox, t]);

  const reveal = useCallback(() => {
    steppedRef.current = true;
    setShowAnswer(true);
  }, []);

  /* ── keyboard shortcuts ─────────────────────── */
  // Space or Enter reveals; then the arrows rate (keys 1 to 3 are the
  // answer buttons'). U takes the last answer back. Escape leaves (the bar's).
  const keys = useMemo(() => {
    const all = { u: undo, U: undo };
    if (status !== "ready" || !item || leaving) return all;
    if (!showAnswer) {
      const show = (e) => {
        e.preventDefault();
        reveal();
      };
      return { ...all, " ": show, Enter: show };
    }
    const press = (dir) => (e) => {
      e.preventDefault();
      rate(dir);
    };
    return { ...all, ArrowLeft: press("left"), ArrowDown: press("down"), ArrowRight: press("right") };
  }, [status, item, leaving, showAnswer, reveal, rate, undo]);
  useExerciseKeys({ bindings: keys });

  const ratings = useMemo(
    () => RATINGS.map(({ dir, rating, tone }) => ({
      key: dir,
      label: t(`practice.srs.${rating}`),
      tone,
      onChoose: () => rate(dir),
    })),
    [t, rate],
  );

  // What is left of the day, never what is beyond it.
  let line = "";
  if (item) line = item.repeat ? t("practice.srs.repeat") : cardsLeftText(t, counts);

  /* ── renders ────────────────────────────────── */
  // The bar stays in every state, so Leave is always there; the body changes.
  let body;
  if (status === "loading") {
    body = <PageState kind="loading" className="py-16 text-center" />;
  } else if (status === "error") {
    body = (
      <ExerciseCard labelledBy={frontId}>
        <PageState
          kind="error"
          on="panel"
          id={frontId}
          message={serverText(error) || t("practice.srs.loadError")}
          onRetry={() => ask(request.more)}
        />
      </ExerciseCard>
    );
  } else if (!item) {
    body = (
      <FlashcardsEnd
        counts={counts}
        plan={plan}
        unsent={waiting > 0}
        onMore={() => ask(MORE)}
        onGoOn={() => ask(0)}
        backTo={BACK_TO}
      />
    );
  } else {
    body = (
      <>
        <Flashcard
          key={round.pos}
          card={item.card}
          isEn={user?.target_language === "en"}
          titleId={frontId}
          describedBy={item.repeat ? lineId : undefined}
          open={showAnswer}
          leaving={leaving}
          lessMotion={lessMotion}
          onReveal={reveal}
          onRate={rate}
        />

        {showAnswer && (
          <AnswerButtons
            options={ratings}
            label={t("practice.srs.rate")}
            keysHint={t("practice.srs.keys")}
            disabled={Boolean(leaving)}
          />
        )}
      </>
    );
  }

  return (
    <div className={cx(EXERCISE_PAGE, "select-none")}>
      <ExerciseBar
        title={t("practice.srs.title")}
        done={counts.done}
        total={status === "ready" ? counts.total : 0}
        backTo={BACK_TO}
      />
      <div className={EXERCISE_BODY}>
        {/* The line over the card and Undo, always in the same place. */}
        {status !== "loading" && (line || last) && (
          <div className="mx-auto mb-3 flex min-h-11 max-w-[560px] flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1">
            <p id={lineId} className="m-0 text-small text-fg">{line}</p>
            {last && (
              <button
                type="button"
                onClick={undo}
                aria-keyshortcuts="U"
                className={cx(
                  "glass-control inline-flex min-h-11 cursor-pointer items-center gap-2 px-5 text-small font-semibold text-fg",
                  "transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-(--control-hover)",
                  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent",
                )}
              >
                {t("practice.srs.undo")}
                <kbd aria-hidden="true" className="font-mono text-caption font-normal pointer-coarse:hidden">U</kbd>
              </button>
            )}
          </div>
        )}
        {body}
        <p role="status" className="sr-only">{said}</p>
        {/* Calm lines, not errors: what waits is safe. */}
        <div role="status" className="mx-auto max-w-[560px] px-1 text-center text-small text-fg">
          {waiting > 0 && <p className="m-0 mt-5">{t("practice.srs.unsent", { count: waiting })}</p>}
          {refused > 0 && <p className="m-0 mt-5">{t("practice.srs.refused", { count: refused })}</p>}
          {undoRefused > 0 && <p className="m-0 mt-5">{t("practice.srs.undoRefused", { count: undoRefused })}</p>}
        </div>
      </div>
    </div>
  );
}
