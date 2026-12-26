import test from "node:test";
import assert from "node:assert/strict";
import { stripAccents, foldText, lowerText, accentFixes, frenchSpaces, shuffle, stripArticle } from "./text.js";

test("stripAccents removes combining marks", () => {
  assert.equal(stripAccents("déménagé"), "demenage");
});

test("foldText trims, lower-cases and strips accents", () => {
  assert.equal(foldText("  Élève "), "eleve");
});

test("lowerText trims and lower-cases, keeping the accents in one form", () => {
  assert.equal(lowerText("  Élève "), "élève");
  assert.equal(lowerText("e\u0301"), "\u00e9");
});

test("accentFixes names the expected letter at each place whose accent differs", () => {
  assert.deepEqual(accentFixes("hopital", "hôpital"), ["ô"]);
  assert.deepEqual(accentFixes("Ecole", "école"), ["é"]);
  assert.deepEqual(accentFixes("refrigerateur", "réfrigérateur"), ["é", "é"]);
  assert.deepEqual(accentFixes("élève", "élevé"), ["e", "é"]);
});

test("accentFixes lines a word without its article up with the expected one", () => {
  assert.deepEqual(accentFixes("hopital", "l'hôpital"), ["ô"]);
  assert.deepEqual(accentFixes("l'hopital", "l'hôpital"), ["ô"]);
});

test("accentFixes is empty for the same word or another word", () => {
  assert.deepEqual(accentFixes("hôpital", "hôpital"), []);
  assert.deepEqual(accentFixes("hopitaux", "hôpital"), []);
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

test("frenchSpaces keeps the French signs with their word, one character for one", () => {
  const text = "Il dit : « Tu viens ? » ; elle rit !\nPuis : rien.";
  const shown = frenchSpaces(text, "fr");
  assert.equal(shown, "Il dit\u00a0: «\u00a0Tu viens\u00a0?\u00a0»\u00a0; elle rit\u00a0!\nPuis\u00a0: rien.");
  assert.equal(shown.length, text.length);
  assert.equal(frenchSpaces("Oui, bien. L'idée: non!", "fr"), "Oui, bien. L'idée: non!");
});

test("frenchSpaces leaves other languages and an empty text alone", () => {
  assert.equal(frenchSpaces("sells above items : a lot", "en"), "sells above items : a lot");
  assert.equal(frenchSpaces("Quoi ?", undefined), "Quoi ?");
  assert.equal(frenchSpaces("", "fr"), "");
  assert.equal(frenchSpaces(null, "fr"), null);
  assert.equal(frenchSpaces(undefined, "fr"), undefined);
});

test("frenchSpaces gives back what is not a text as it is", () => {
  const list = ["Bien !", "Continue."];
  for (const value of [list, { a: 1 }, 7, true]) assert.equal(frenchSpaces(value, "fr"), value);
});
