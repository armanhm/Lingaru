/*
 * One round of flashcards, as plain data: `items` in the order they are
 * shown and `pos`, the one on screen. A card marked "again" comes back at the
 * end, as often as it is not known (`repeat`), but it is one card in every
 * count, and its first answer is the one that says whether it was known. A
 * repeat taken back from the round before counts in none.
 */

/** The server sends the reviews first, then the new words. */
export function newRound(cards, plan, skip = new Set()) {
  const items = cards
    .map((card, i) => ({ card, fresh: i >= plan.reviews, repeat: false }))
    .filter(({ card }) => !skip.has(card.id));
  return { items, pos: 0 };
}

export function answerCard({ items, pos }, rating) {
  const item = items[pos];
  const next = items.map((other, i) => (i === pos ? { ...item, rating } : other));
  if (rating === "again") next.push({ ...item, repeat: true });
  return { items: next, pos: pos + 1 };
}

/*
 * The round before the last answer, to `item`. When a new round has begun
 * since ("a few more"), the card comes back in front of it.
 */
export function takeBack({ items, pos }, item) {
  const shown = { ...item };
  delete shown.rating;
  if (pos === 0) return { items: [shown, ...items], pos: 0 };
  const before = items.map((other, i) => (i === pos - 1 ? shown : other));
  if (items[pos - 1].rating === "again") before.pop();
  return { items: before, pos: pos - 1 };
}

export function roundCounts({ items, pos }) {
  const answered = items.slice(0, pos);
  const left = items.slice(pos).filter((item) => !item.repeat);
  const firsts = answered.filter((item) => !item.repeat);
  const own = new Set(items.filter((item) => !item.repeat).map((item) => item.card.id));
  return {
    total: own.size,
    done: answered.filter((item) => item.rating !== "again" && own.has(item.card.id)).length,
    reviews: left.filter((item) => !item.fresh).length,
    fresh: left.filter((item) => item.fresh).length,
    known: firsts.filter((item) => item.rating !== "again").length,
    again: firsts.filter((item) => item.rating === "again").length,
  };
}

/** What is left, in words: "12 to review, 5 new", or "5 new words". */
export function cardsLeftText(t, { reviews, fresh }) {
  if (reviews === 0) return t("practice.srs.onlyNewLeft", { count: fresh });
  const left = t("practice.srs.reviewsLeft", { count: reviews });
  return fresh > 0 ? `${left}, ${t("practice.srs.newLeft", { count: fresh })}` : left;
}
