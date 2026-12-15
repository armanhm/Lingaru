/*
 * Where a word's card goes (MarkedText), in px from the text's own box.
 *   box          the text's box, in viewport px
 *   first, last  the word's first and last line boxes (the same box unless
 *                a phrase wraps), in viewport px
 *   card         { width, height } of the card
 *   bottom       the lowest the card may reach: the viewport's height less
 *                the room the glass menu takes (--menu-clearance)
 * The card sits under the last line, its left edge at that line's. When
 * under would reach past `bottom` and there is room above the first line, it
 * sits above that line instead, its left edge at that line's. Either way it
 * never covers the word, and stays inside the text's width.
 * Returns { left, top, placement }.
 */
export function placeCard({ box, first, last, card, bottom, gap = 6 }) {
  const leftOf = (line) => Math.min(Math.max(0, line.left - box.left), Math.max(0, box.width - card.width));
  const fitsBelow = last.bottom + gap + card.height <= bottom;
  const fitsAbove = first.top - gap - card.height >= 0;
  if (!fitsBelow && fitsAbove) {
    return { left: leftOf(first), top: first.top - box.top - gap - card.height, placement: "above" };
  }
  return { left: leftOf(last), top: last.bottom - box.top + gap, placement: "below" };
}

export default placeCard;
