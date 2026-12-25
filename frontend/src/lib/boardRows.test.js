import test from "node:test";
import assert from "node:assert/strict";
import { packRows } from "./boardRows.js";

const ids = (rows) => rows.map((row) => row.map((card) => card.id));
const ALL = ["path", "session", "compass", "days", "word_of_day", "tcf", "flashcards"];

test("a desktop: the path alone, then session, compass and days, then the small cards", () => {
  const rows = packRows(ALL, 1104);
  assert.deepEqual(ids(rows), [["path"], ["session", "compass", "days"], ["word_of_day", "tcf", "flashcards"]]);
  assert.ok(rows[1][0].weight > rows[1][1].weight && rows[1][1].weight > rows[1][2].weight);
});

test("a small laptop has two in a row, a phone one", () => {
  assert.deepEqual(ids(packRows(ALL, 820)), [["path"], ["session", "compass"], ["days", "word_of_day"], ["tcf", "flashcards"]]);
  assert.deepEqual(ids(packRows(ALL, 358)), ALL.map((id) => [id]));
});

test("any order and any choice still fills its rows", () => {
  assert.deepEqual(ids(packRows(["session", "days"], 1104)), [["session", "days"]]);
  assert.deepEqual(ids(packRows(["session", "flashcards", "compass", "path", "days"], 1104)), [
    ["session", "flashcards", "compass"],
    ["path"],
    ["days"],
  ]);
  assert.deepEqual(ids(packRows(["session", "quick_ask"], 1104)), [["session"], ["quick_ask"]]);
});
