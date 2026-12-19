/*
 * While a card is dragged (useSwipe): the answer it leans toward, as a word
 * on the card (`left` to the left, `right` to the right), stronger the
 * further it goes. Each side is { value, label, lang }: `value` names it in
 * data-swipe, `label` is drawn, `lang` its language when not the
 * interface's. For the eye only: the answer is said by the result.
 */
export function SwipeOverlay({ dx, threshold, left, right }) {
  const lean = Math.max(-1, Math.min(1, dx / threshold));
  if (lean === 0) return null;
  const side = lean > 0 ? right : left;
  return (
    <div
      aria-hidden="true"
      data-swipe={side.value}
      className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-panel bg-(--sheet-fill)"
      style={{ opacity: Math.abs(lean) * 0.92 }}
    >
      <span lang={side.lang} className="px-4 text-display font-semibold break-words text-fg">
        {side.label}
      </span>
    </div>
  );
}

export default SwipeOverlay;
