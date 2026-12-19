import { useRef, useState } from "react";

// How far a card is dragged sideways before it answers, in px.
export const SWIPE_THRESHOLD = 60;

/*
 * A card that answers by a sideways swipe (Gender snap, Speed round). Spread
 * `handlers` on the card and give it `touch-pan-y`, so a phone still scrolls
 * the page up and down and only a sideways drag is the swipe.
 *
 * On release, a drag more sideways than up or down and past `threshold`
 * calls onSwipe("right") or onSwipe("left"), which says whether the answer
 * was taken (useMiniGame's answer() keeps it to one per item). Short of the
 * threshold, mostly up or down, cancelled, or not taken, the card springs
 * back (`dx` goes to 0) and nothing is answered. `disabled` (the count-in,
 * the result showing) ignores a new drag. A drag that starts on a button in
 * the card (a sound) is the button's.
 *
 * Returns { dx, dragging, reset, handlers }: `dx` the sideways offset to draw,
 * `dragging` while a finger or the mouse holds the card, `reset()` drops a
 * drag under way (an answer by a key or a button meanwhile).
 */
export function useSwipe({ onSwipe, disabled = false, threshold = SWIPE_THRESHOLD }) {
  // The drag under way, read by the handlers ahead of React's renders.
  const drag = useRef(null);
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);

  const reset = () => {
    drag.current = null;
    setDragging(false);
    setDx(0);
  };

  const onPointerDown = (e) => {
    if (disabled || e.button > 0 || e.target.closest?.("button")) return;
    drag.current = { x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
    setDragging(true);
    setDx(0);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e) => {
    const now = drag.current;
    if (!now) return;
    now.dx = e.clientX - now.x;
    now.dy = e.clientY - now.y;
    setDx(now.dx);
  };
  const onPointerUp = () => {
    const now = drag.current;
    if (!now) return;
    drag.current = null;
    setDragging(false);
    const sideways = Math.abs(now.dx) > Math.abs(now.dy);
    let taken = false;
    if (sideways && now.dx > threshold) taken = onSwipe("right");
    else if (sideways && now.dx < -threshold) taken = onSwipe("left");
    if (!taken) setDx(0);
  };

  return {
    dx,
    dragging,
    reset,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: reset },
  };
}
