import { useEffect, useState, useCallback, useRef, useId, useMemo } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getSRSDueCards, submitSRSReview } from "../api/progress";
import AudioPlayButton from "../components/AudioPlayButton";
import { useAuth } from "../contexts/AuthContext";
import { cx } from "../components/ui";
import { markActivity, clearActivity } from "../hooks/useResumeSession";
import { SuccessIcon } from "../components/icons";
import { PageState } from "../components/patterns";
import {
  ExerciseBar,
  ExerciseCard,
  AnswerButtons,
  ExerciseEnd,
  useExerciseKeys,
  focusExerciseCard,
  EXERCISE_ACTION,
  EXERCISE_BODY,
  EXERCISE_PAGE,
} from "../components/patterns/exercise";

/*
 * Flashcards (/practice/srs), on the Exercise pattern: the due cards one at a
 * time, the answer shown on request (the button, Space or Enter), then rated
 * Again, Hard or Easy with the buttons, keys 1 to 3, the arrows (left, down,
 * right) or a swipe of the card in the same directions. Each rating is saved
 * at once, so leaving at any point loses nothing.
 */

/* ── swipe config ─────────────────────────────────── */
const SWIPE_THRESHOLD = 80;         // px to commit
const FLY_DISTANCE    = 600;        // px off-screen
const FLY_DURATION    = 300;        // ms exit animation

const QUALITY_MAP = {
  right: { value: 5, label: "easy", tone: "easy" },
  left:  { value: 1, label: "again", tone: "again" },
  down:  { value: 3, label: "hard", tone: "hard" },
};

// The three ratings in button order (keys 1, 2, 3): Again, Hard, Easy.
const RATINGS = ["left", "down", "right"];

// Tinted while the card is dragged toward a rating: the tone's panel colour
// behind its text colour (a pair the contrast gate checks).
const OVERLAY = {
  right: "bg-ok-bg text-ok",
  left: "bg-err-bg text-err",
  down: "bg-warn-bg text-warn",
};
const EDGE = { right: "ring-2 ring-ok", left: "ring-2 ring-err", down: "ring-2 ring-warn" };

const BACK_TO = "/practice";
const HERE = "/practice/srs";

function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

/* ── swipe indicator overlays ─────────────────────── */
function SwipeOverlay({ dx, dy, threshold }) {
  const { t } = useTranslation();
  const rx = clamp(dx / threshold, -1, 1);
  const ry = clamp(dy / threshold, 0, 1);

  const opacity = {
    right: Math.max(0, rx),
    left: Math.max(0, -rx),
    down: ry > 0.3 ? ry : 0,
  };

  return (
    <>
      {RATINGS.map((dir) => (
        <div
          key={dir}
          aria-hidden="true"
          className={cx("pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-panel", OVERLAY[dir])}
          style={{ opacity: opacity[dir] * 0.92 }}
        >
          <span className="text-h3">{t(`practice.srs.${QUALITY_MAP[dir].label}`)}</span>
        </div>
      ))}
    </>
  );
}

/*
 * Each round is one mount of FlashcardRound. "Again" at the end (onAgain)
 * starts the next with a new key: a fresh round asks for the due cards
 * again, and its card takes focus once it shows, as the button is gone.
 */
export default function SRSReview() {
  const [round, setRound] = useState(0);
  const again = useCallback(() => setRound((r) => r + 1), []);
  return <FlashcardRound key={round} onAgain={again} again={round > 0} />;
}

function FlashcardRound({ onAgain, again }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const frontId = useId();
  const [cards, setCards] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);   // { detail from the server, or the key of our line, and whether Retry can load again }
  const [attempt, setAttempt] = useState(0);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [easyCount, setEasyCount] = useState(0);
  const [done, setDone] = useState(false);

  /* drag state */
  const [dragging, setDragging] = useState(false);
  const [dx, setDx] = useState(0);
  const [dy, setDy] = useState(0);
  const [exiting, setExiting] = useState(null);   // {x,y} target when flying off
  const startRef = useRef(null);
  const submittingRef = useRef(false);
  // Set by the first reveal or rating (from the start in a round begun with
  // Again); from then on each step hands focus to the card, as the control
  // that had it is gone.
  const steppedRef = useRef(again);

  const flashcardLimit = user?.preferences?.flashcard_count ?? 20;

  useEffect(() => {
    markActivity("Flashcard review in progress", HERE);
    getSRSDueCards(flashcardLimit)
      .then((res) => {
        setCards(res.data.cards || []);
        if ((res.data.count ?? res.data.cards?.length ?? 0) === 0) setDone(true);
      })
      .catch((err) => setError({ detail: err.response?.data?.detail, key: "practice.srs.loadError", load: true }))
      .finally(() => setLoading(false));
  }, [flashcardLimit, attempt]);

  useEffect(() => {
    if (done) clearActivity();
  }, [done]);

  // Each of these is a step that can take away the focused control, so the
  // card takes focus once a step was made: the reveal, the next card, the
  // end, and an error (a save that failed, so the card now holds the error
  // line). `loading` ends a Retry: the cards, or the error again, take focus.
  useEffect(() => {
    if (steppedRef.current) focusExerciseCard();
  }, [showAnswer, currentIndex, done, error, loading]);

  // The cards could not load: ask for them again (the error line's Retry).
  const retryLoad = useCallback(() => {
    steppedRef.current = true;
    setError(null);
    setLoading(true);
    setAttempt((a) => a + 1);
  }, []);

  /* ── advance to next card ───────────────────── */
  const advance = useCallback(() => {
    setShowAnswer(false);
    setDx(0);
    setDy(0);
    setExiting(null);
    setDragging(false);
    if (currentIndex + 1 < cards.length) {
      setCurrentIndex((i) => i + 1);
    } else {
      setDone(true);
    }
  }, [currentIndex, cards.length]);

  /* ── submit rating ──────────────────────────── */
  const handleRate = useCallback(async (quality, exitDir) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    steppedRef.current = true;
    const card = cards[currentIndex];

    // Fly the card off-screen
    const targets = {
      right: { x: FLY_DISTANCE, y: 0 },
      left:  { x: -FLY_DISTANCE, y: 0 },
      down:  { x: 0, y: FLY_DISTANCE },
    };
    setExiting(targets[exitDir] || targets.right);

    try {
      await submitSRSReview(card.id, quality);
      setReviewedCount((prev) => prev + 1);
      // Easy counts as right at the end; Hard and Again are to review.
      if (quality === QUALITY_MAP.right.value) setEasyCount((prev) => prev + 1);
    } catch (err) {
      setError({ detail: err.response?.data?.detail, key: "practice.srs.saveError" });
    }

    setTimeout(() => {
      submittingRef.current = false;
      advance();
    }, FLY_DURATION);
  }, [cards, currentIndex, advance]);

  /* ── pointer / touch handlers ───────────────── */
  const onPointerDown = (e) => {
    if (!showAnswer || exiting) return;
    startRef.current = { x: e.clientX, y: e.clientY };
    setDragging(true);
    setDx(0);
    setDy(0);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e) => {
    if (!dragging || !startRef.current) return;
    setDx(e.clientX - startRef.current.x);
    setDy(Math.max(0, e.clientY - startRef.current.y)); // only allow drag down, not up
  };

  const onPointerUp = () => {
    if (!dragging) return;
    setDragging(false);
    startRef.current = null;

    // Determine if threshold met
    if (dx > SWIPE_THRESHOLD) {
      handleRate(QUALITY_MAP.right.value, "right");
    } else if (dx < -SWIPE_THRESHOLD) {
      handleRate(QUALITY_MAP.left.value, "left");
    } else if (dy > SWIPE_THRESHOLD) {
      handleRate(QUALITY_MAP.down.value, "down");
    } else {
      // Snap back
      setDx(0);
      setDy(0);
    }
  };

  const handleReveal = () => {
    if (dragging) return;
    steppedRef.current = true;
    setShowAnswer(true);
  };

  /* ── keyboard shortcuts ─────────────────────── */
  // Space or Enter reveals; then the arrows rate (keys 1 to 3 are the
  // answer buttons'). Escape leaves (the bar's).
  const keys = useMemo(() => {
    if (loading || error || done || exiting) return {};
    if (!showAnswer) {
      const reveal = (e) => {
        e.preventDefault();
        steppedRef.current = true;
        setShowAnswer(true);
      };
      return { " ": reveal, Enter: reveal };
    }
    const rate = (dir) => (e) => {
      e.preventDefault();
      handleRate(QUALITY_MAP[dir].value, dir);
    };
    return { ArrowLeft: rate("left"), ArrowDown: rate("down"), ArrowRight: rate("right") };
  }, [loading, error, done, exiting, showAnswer, handleRate]);
  useExerciseKeys({ bindings: keys });

  const ratings = useMemo(
    () =>
      RATINGS.map((dir) => ({
        key: dir,
        label: t(`practice.srs.${QUALITY_MAP[dir].label}`),
        tone: QUALITY_MAP[dir].tone,
        onChoose: () => handleRate(QUALITY_MAP[dir].value, dir),
      })),
    [t, handleRate],
  );

  /* ── renders ────────────────────────────────── */
  // The bar stays in every state, so Leave is always there; the body changes.
  let body;
  if (loading) {
    body = <PageState kind="loading" className="py-16 text-center" />;
  } else if (error) {
    body = (
      <ExerciseCard labelledBy={frontId}>
        <PageState
          kind="error"
          on="panel"
          id={frontId}
          message={error.detail || t(error.key)}
          onRetry={error.load ? retryLoad : undefined}
        />
      </ExerciseCard>
    );
  } else if (done) {
    body =
      reviewedCount === 0 ? (
        <ExerciseCard labelledBy={frontId}>
          <SuccessIcon size={40} mono className="mx-auto text-ok" />
          <h2 id={frontId} className="m-0 mt-4 text-h2 text-fg">
            {t("practice.srs.emptyTitle")}
          </h2>
          <p className="m-0 mx-auto mt-2 max-w-sm text-body text-fg-2">{t("practice.srs.emptyLine")}</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to={BACK_TO} className={EXERCISE_ACTION.secondary}>{t("common.backToPractice")}</Link>
            <Link to="/practice/quiz/random" className={EXERCISE_ACTION.primary}>{t("practice.srs.takeQuiz")}</Link>
          </div>
        </ExerciseCard>
      ) : (
        <ExerciseEnd
          right={easyCount}
          total={reviewedCount}
          review={reviewedCount - easyCount}
          onAgain={onAgain}
          backTo={BACK_TO}
        />
      );
  } else {
    const card = cards[currentIndex];
    const isEn = user?.target_language === "en";
    const frontLabel = t(`languages.${isEn ? "en" : "fr"}`);
    const backLabel = t(`languages.${isEn ? "fr" : "en"}`);
    const frontWord = isEn ? card.english : card.french;
    const backWord = isEn ? card.french : card.english;

    // Card transform
    const tx = exiting ? exiting.x : dx;
    const ty = exiting ? exiting.y : dy;
    const rotate = tx * 0.06;  // slight tilt
    const scale = exiting ? 0.95 : (dragging ? 1.02 : 1);
    const transition = dragging ? "none" : `transform ${FLY_DURATION}ms cubic-bezier(.4,.9,.3,1), opacity ${FLY_DURATION}ms ease`;

    // The edge takes the colour of the rating the card leans toward.
    let edge = "";
    if (showAnswer && !exiting) {
      if (dx > 30)       edge = EDGE.right;
      else if (dx < -30) edge = EDGE.left;
      else if (dy > 30)  edge = EDGE.down;
    }

    body = (
      <>
        <ExerciseCard
          labelledBy={frontId}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className={cx("touch-none", edge)}
          style={{
            transform: `translate(${tx}px, ${ty}px) rotate(${rotate}deg) scale(${scale})`,
            transition,
            opacity: exiting ? 0 : 1,
            cursor: showAnswer ? "grab" : "default",
          }}
        >
          {dragging && showAnswer && (
            <SwipeOverlay dx={dx} dy={dy} threshold={SWIPE_THRESHOLD} />
          )}

          {/* Front, always visible */}
          <p className="m-0 text-small font-medium text-fg-2">{frontLabel}</p>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
            <span
              id={frontId}
              data-card-front=""
              lang={isEn ? "en" : "fr"}
              className="text-h1 break-words text-fg sm:text-display"
            >
              {frontWord}
            </span>
            <AudioPlayButton text={frontWord} lang={isEn ? "en" : "fr"} />
          </div>
          {card.pronunciation && !isEn && (
            <p className="m-0 mt-2 font-mono text-small text-fg-2">/{card.pronunciation}/</p>
          )}

          {/* Back, shown on request */}
          {!showAnswer ? (
            <div className="mt-8">
              <button type="button" onClick={handleReveal} className={EXERCISE_ACTION.primary}>
                {t("practice.srs.reveal")}
              </button>
              <p className="m-0 mt-3 text-small text-fg-2">{t("practice.srs.revealHint")}</p>
            </div>
          ) : (
            <div className="mt-6 border-t border-(--glass-edge) pt-6">
              {!isEn && (
                <>
                  <p className="m-0 text-small font-medium text-fg-2">{backLabel}</p>
                  <p lang="en" className="m-0 mt-1 text-h3 text-fg">{backWord}</p>
                </>
              )}
              {card.example_sentence && (
                <div className={cx(!isEn && "mt-5")}>
                  <p className="m-0 text-small font-medium text-fg-2">{t("practice.srs.example")}</p>
                  <p lang={isEn ? "en" : "fr"} className="m-0 mt-1 text-body text-fg">
                    {card.example_sentence}
                  </p>
                </div>
              )}
              {/* Nothing else to show: say what comes next (the old "Tap
                 again to rate"). */}
              {isEn && !card.example_sentence && (
                <p className="m-0 text-body text-fg-2">{t("practice.srs.rateHint")}</p>
              )}
            </div>
          )}
        </ExerciseCard>

        {showAnswer && (
          <AnswerButtons
            options={ratings}
            label={t("practice.srs.rate")}
            keysHint={t("practice.srs.keys")}
            disabled={Boolean(exiting)}
          />
        )}
      </>
    );
  }

  return (
    <div className={cx(EXERCISE_PAGE, "select-none")}>
      <ExerciseBar
        title={t("practice.srs.title")}
        done={reviewedCount}
        total={cards.length}
        backTo={BACK_TO}
      />
      <div className={EXERCISE_BODY}>{body}</div>
    </div>
  );
}
