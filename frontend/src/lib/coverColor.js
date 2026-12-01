// The notebook covers' colours, in shelf order. Each key has two fixed CSS
// variables in index.css: --nb-<key> (the cover) and --nb-<key>-spine.
export const COVER_COLORS = ["navy", "forest", "brick", "slate", "plum", "ochre"];

/**
 * The cover colour of the notebook with this id: always the same key for the
 * same id, and the keys taken in turn, so neighbouring ids differ and any run
 * of ids spreads evenly over the colours. Anything that is not a finite
 * number (NaN, Infinity, undefined) gets the first colour.
 */
export function coverColor(id) {
  const number = Number(id);
  const n = Number.isFinite(number) ? Math.trunc(number) : 0;
  const count = COVER_COLORS.length;
  return COVER_COLORS[((n % count) + count) % count];
}
