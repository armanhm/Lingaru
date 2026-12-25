import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import AudioPlayButton from "../AudioPlayButton";
import { cx } from "../ui";
import { ExerciseCard, EXERCISE_ACTION } from "../patterns/exercise";
import { useFitsInView } from "../../hooks/useFitsInView";
import { CARD_SCROLL, FLY_DURATION, RATINGS } from "./ratings";

const SWIPE_THRESHOLD = 80;         // px to commit
const REST = { x: 0, y: 0 };
const AWAY = { left: { x: -600, y: 0 }, down: { x: 0, y: 600 }, right: { x: 600, y: 0 } };

// What stands around the card on screen: the bar, the line over it, the
// ratings and their hint.
const AROUND_CARD = 260;

// Tinted while the card is dragged toward a rating: the tone's panel colour
// behind its text colour (a pair the contrast gate checks).
const OVERLAY = {
  right: "bg-ok-bg text-ok",
  left: "bg-err-bg text-err",
  down: "bg-warn-bg text-warn",
};
const EDGE = { right: "ring-2 ring-ok", left: "ring-2 ring-err", down: "ring-2 ring-warn" };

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
      {RATINGS.map(({ dir, rating }) => (
        <div
          key={dir}
          aria-hidden="true"
          className={cx("pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-panel", OVERLAY[dir])}
          style={{ opacity: opacity[dir] * 0.92 }}
        >
          <span className="text-h3">{t(`practice.srs.${rating}`)}</span>
        </div>
      ))}
    </>
  );
}

/*
 * One flashcard: the word, then (`open`) its meaning and an example. Open, it
 * can be dragged: past the threshold the direction rates it (ratings.js),
 * short of it the card snaps back. `leaving` is the direction it flies off in
 * once rated, by any means; with less motion it only fades. The page keys it
 * by its place in the round, so each card starts at rest.
 */
export function Flashcard({ card, isEn, titleId, describedBy, open, leaving, lessMotion, onReveal, onRate }) {
  const { t } = useTranslation();
  const [drag, setDrag] = useState(null);   // { x, y } while a pointer holds the card
  const startRef = useRef(null);
  const cardRef = useRef(null);
  // A card taller than the screen must scroll under the finger; the ratings
  // stay below it, and a sideways swipe still works.
  const { room, full } = useFitsInView(cardRef, AROUND_CARD);
  const tall = full > 0 && full > room;

  const onPointerDown = (e) => {
    if (!open || leaving) return;
    startRef.current = { x: e.clientX, y: e.clientY };
    setDrag(REST);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e) => {
    if (!startRef.current) return;
    // Down only, not up.
    setDrag({ x: e.clientX - startRef.current.x, y: Math.max(0, e.clientY - startRef.current.y) });
  };

  const release = () => {
    startRef.current = null;
    setDrag(null);
  };

  const onPointerUp = () => {
    if (!startRef.current) return;
    release();
    if (drag.x > SWIPE_THRESHOLD) onRate("right");
    else if (drag.x < -SWIPE_THRESHOLD) onRate("left");
    else if (drag.y > SWIPE_THRESHOLD) onRate("down");
  };

  const frontLabel = t(`languages.${isEn ? "en" : "fr"}`);
  const backLabel = t(`languages.${isEn ? "fr" : "en"}`);
  const frontWord = isEn ? card.english : card.french;
  const backWord = isEn ? card.french : card.english;
  // A word saved with itself as its meaning (Our Notes) has none to show.
  const hasMeaning = Boolean(backWord) && backWord !== frontWord;

  // Card transform
  const gone = leaving && !lessMotion ? AWAY[leaving] : null;
  const { x: tx, y: ty } = gone ?? drag ?? REST;
  const rotate = tx * 0.06;  // slight tilt
  const scale = gone ? 0.95 : (drag ? 1.02 : 1);
  const transition = drag ? "none" : `transform ${FLY_DURATION}ms cubic-bezier(.4,.9,.3,1), opacity ${FLY_DURATION}ms ease`;

  // The edge takes the colour of the rating the card leans toward.
  let edge = "";
  if (drag) {
    if (drag.x > 30)       edge = EDGE.right;
    else if (drag.x < -30) edge = EDGE.left;
    else if (drag.y > 30)  edge = EDGE.down;
  }

  return (
    <ExerciseCard
      ref={cardRef}
      labelledBy={titleId}
      aria-describedby={describedBy}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={release}
      className={cx(CARD_SCROLL, tall ? "touch-pan-y" : "touch-none", edge)}
      style={{
        transform: `translate(${tx}px, ${ty}px) rotate(${rotate}deg) scale(${scale})`,
        transition,
        opacity: leaving ? 0 : 1,
        cursor: open ? "grab" : "default",
      }}
    >
      {drag && <SwipeOverlay dx={drag.x} dy={drag.y} threshold={SWIPE_THRESHOLD} />}

      {/* Front, always visible */}
      <p className="m-0 text-small font-medium text-fg-2">{frontLabel}</p>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
        <span
          id={titleId}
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
      {!open ? (
        <div className="mt-8">
          <button type="button" onClick={onReveal} className={EXERCISE_ACTION.primary}>
            {t("practice.srs.reveal")}
          </button>
          <p className="m-0 mt-3 text-small text-fg-2">{t("practice.srs.revealHint")}</p>
        </div>
      ) : (
        <div className="mt-6 border-t border-(--glass-edge) pt-6">
          {hasMeaning && (
            <>
              <p className="m-0 text-small font-medium text-fg-2">{backLabel}</p>
              <p lang={isEn ? "fr" : "en"} className="m-0 mt-1 text-h3 break-words text-fg">{backWord}</p>
            </>
          )}
          {card.example_sentence && (
            <div className={cx(hasMeaning && "mt-5")}>
              <p className="m-0 text-small font-medium text-fg-2">{t("practice.srs.example")}</p>
              <p lang={isEn ? "en" : "fr"} className="m-0 mt-1 text-body text-fg">
                {card.example_sentence}
              </p>
            </div>
          )}
          {/* Nothing to show: say what comes next. */}
          {!hasMeaning && !card.example_sentence && (
            <p className="m-0 text-body text-fg-2">{t("practice.srs.rateHint")}</p>
          )}
        </div>
      )}
    </ExerciseCard>
  );
}

export default Flashcard;
