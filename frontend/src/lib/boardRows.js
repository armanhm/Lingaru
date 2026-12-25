/*
 * How the cards of the first page share its rows: each card brings its weight,
 * a row is full at twelve on a desktop and at nine on a small laptop, and the
 * cards of a row then share its whole width by weight. So any order and any
 * choice of cards gives full rows, and what comes first in the page comes
 * first on the screen. The path has a row of its own.
 */
const FULL_ROW = 12;
const WEIGHTS = { session: 4.6, compass: 4, days: 3.4, word_of_day: 4.6, tcf: 4, flashcards: 3.4 };

const capacity = (width) => (width >= 960 ? FULL_ROW : width >= 640 ? 9 : 0);

/** Rows of { id, weight } for the cards `ids`, on a board `width` pixels wide. */
export function packRows(ids, width) {
  const full = capacity(width);
  const rows = [];
  let used = Infinity;
  for (const id of ids) {
    const weight = WEIGHTS[id] ?? FULL_ROW;
    if (used + weight > full) {
      rows.push([]);
      used = 0;
    }
    rows.at(-1).push({ id, weight });
    used += weight;
  }
  return rows;
}
