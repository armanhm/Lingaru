import { test } from "node:test";
import assert from "node:assert/strict";
import { answerCard, newRound, roundCounts, takeBack } from "./flashcardRound.js";

const cards = [1, 2, 3].map((id) => ({ id }));
const start = () => newRound(cards, { reviews: 2 });
const play = (round, ...ratings) => ratings.reduce(answerCard, round);

test("the first cards are the reviews, the others new", () => {
  assert.deepEqual(roundCounts(start()), { total: 3, done: 0, reviews: 2, fresh: 1, known: 0, again: 0 });
  // Cards whose answers still wait to be sent are not shown again.
  assert.deepEqual(roundCounts(newRound(cards, { reviews: 2 }, new Set([1]))), {
    total: 2, done: 0, reviews: 1, fresh: 1, known: 0, again: 0,
  });
});

test("a card marked again comes back at the end and is counted once", () => {
  let round = play(start(), "again", "hard", "good");
  assert.deepEqual(roundCounts(round), { total: 3, done: 2, reviews: 0, fresh: 0, known: 2, again: 1 });
  assert.equal(round.items[round.pos].card.id, 1);
  assert.equal(round.items[round.pos].repeat, true);
  // Until it is known; the first answer is the one that counts.
  round = play(round, "again");
  assert.equal(round.items[round.pos].card.id, 1);
  round = play(round, "good");
  assert.equal(round.items[round.pos], undefined);
  assert.deepEqual(roundCounts(round), { total: 3, done: 3, reviews: 0, fresh: 0, known: 2, again: 1 });
});

test("taking an answer back gives the round as it was", () => {
  for (const rating of ["again", "hard", "good"]) {
    const before = play(start(), "good");
    assert.deepEqual(takeBack(answerCard(before, rating), before.items[1]), before);
  }
  const last = play(start(), "good", "again", "good");
  assert.deepEqual(takeBack(answerCard(last, "good"), last.items[3]), last);
});

test("an answer of the round before comes back in front of the new one", () => {
  const old = play(start(), "good", "good");
  const more = newRound([{ id: 8 }], { reviews: 0 });
  const round = takeBack(more, old.items[2]);
  assert.deepEqual(round.items.map((i) => i.card.id), [3, 8]);
  assert.deepEqual(roundCounts(round), { total: 2, done: 0, reviews: 0, fresh: 2, known: 0, again: 0 });
  assert.deepEqual(roundCounts(answerCard(round, "good")).done, 1);
});

test("a repeat of the round before is not a card of the new one", () => {
  const old = play(newRound([{ id: 3 }], { reviews: 1 }), "again", "good");
  const round = takeBack(newRound([{ id: 8 }], { reviews: 0 }), old.items[1]);
  assert.equal(round.items[0].repeat, true);
  assert.deepEqual(roundCounts(round), { total: 1, done: 0, reviews: 0, fresh: 1, known: 0, again: 0 });
  assert.deepEqual(roundCounts(play(round, "good")), { total: 1, done: 0, reviews: 0, fresh: 1, known: 0, again: 0 });
  assert.deepEqual(roundCounts(play(round, "good", "hard")), { total: 1, done: 1, reviews: 0, fresh: 0, known: 1, again: 0 });
});
