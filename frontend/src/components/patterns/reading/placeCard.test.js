import test from "node:test";
import assert from "node:assert/strict";
import { placeCard } from "./placeCard.js";

const box = { left: 40, top: 100, width: 300 };
const card = { width: 200, height: 120 };

test("placeCard: under the word's line, its left edge at the line's", () => {
  const line = { left: 90, top: 300, bottom: 330 };
  assert.deepEqual(placeCard({ box, first: line, last: line, card, bottom: 700 }), { left: 50, top: 236, placement: "below" });
});

test("placeCard: kept inside the text's width", () => {
  const line = { left: 320, top: 300, bottom: 330 };
  assert.equal(placeCard({ box, first: line, last: line, card, bottom: 700 }).left, 100);
  assert.equal(placeCard({ box, first: { ...line, left: 10 }, last: { ...line, left: 10 }, card, bottom: 700 }).left, 0);
});

test("placeCard: above the line when under would reach the menu, if there is room above", () => {
  const line = { left: 90, top: 560, bottom: 590 };
  // 590 + 6 + 120 = 716 > 700 - 88 (the menu's room): above, its bottom 6 px over the line.
  assert.deepEqual(placeCard({ box, first: line, last: line, card, bottom: 612 }), { left: 50, top: 334, placement: "above" });
  // No room above either: it stays under.
  const high = { left: 90, top: 100, bottom: 130 };
  assert.equal(placeCard({ box, first: high, last: high, card, bottom: 200 }).placement, "below");
});

test("placeCard: a phrase that wraps goes under its last line, or above its first", () => {
  const first = { left: 250, top: 520, bottom: 550 };
  const last = { left: 40, top: 550, bottom: 580 };
  assert.deepEqual(placeCard({ box, first, last, card, bottom: 900 }), { left: 0, top: 486, placement: "below" });
  assert.deepEqual(placeCard({ box, first, last, card, bottom: 650 }), { left: 100, top: 294, placement: "above" });
});
