import test from "node:test";
import assert from "node:assert/strict";
import { COVER_COLORS, coverColor } from "./coverColor.js";

test("there are six cover colours, each named once", () => {
  assert.equal(COVER_COLORS.length, 6);
  assert.equal(new Set(COVER_COLORS).size, 6);
});

test("the same id always gives the same colour", () => {
  for (const id of [1, 2, 7, 42, 1000]) {
    assert.equal(coverColor(id), coverColor(id));
  }
});

test("ids 1 to 60 use every colour, evenly", () => {
  const counts = new Map(COVER_COLORS.map((key) => [key, 0]));
  for (let id = 1; id <= 60; id += 1) counts.set(coverColor(id), counts.get(coverColor(id)) + 1);
  for (const key of COVER_COLORS) assert.equal(counts.get(key), 10, key);
});

test("the result is always one of the cover colours", () => {
  for (const id of [0, 1, 5, 6, 59, 61, 12345, -3, 2.5, NaN, undefined, "7"]) {
    assert.ok(COVER_COLORS.includes(coverColor(id)), `${id} -> ${coverColor(id)}`);
  }
});

test("neighbouring ids get different colours", () => {
  for (let id = 1; id < 60; id += 1) assert.notEqual(coverColor(id), coverColor(id + 1));
});

test("a number that is not finite gets the first colour", () => {
  for (const id of [Infinity, -Infinity, NaN]) assert.equal(coverColor(id), COVER_COLORS[0], String(id));
});
