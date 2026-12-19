import test from "node:test";
import assert from "node:assert/strict";
import { stripAccents, foldText, shuffle, stripArticle } from "./text.js";

test("stripAccents removes combining marks", () => {
  assert.equal(stripAccents("déménagé"), "demenage");
});

test("foldText trims, lower-cases and strips accents", () => {
  assert.equal(foldText("  Élève "), "eleve");
});

test("shuffle returns a new array with the same members and leaves the input alone", () => {
  const input = [1, 2, 3];
  const out = shuffle(input, () => 0);
  assert.notEqual(out, input);
  assert.deepEqual([...out].sort(), [1, 2, 3]);
  assert.deepEqual(input, [1, 2, 3]);
});

test("stripArticle removes one leading article, any case", () => {
  assert.equal(stripArticle("l'école"), "école");
  assert.equal(stripArticle("Les amis"), "amis");
  assert.equal(stripArticle("une table"), "table");
  assert.equal(stripArticle("lendemain"), "lendemain");
});
