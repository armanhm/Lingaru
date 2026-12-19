import test from "node:test";
import assert from "node:assert/strict";
import { sentenceAround } from "./sentence.js";

const at = (text, word, from = 0) => {
  const start = text.indexOf(word, from);
  return [start, start + word.length];
};

test("the sentence around a word, trimmed", () =>
  assert.equal(sentenceAround("Il pleut. Camille lit au café! Puis rien.", 18, 21), "Camille lit au café!"));

test("a question mark and an ellipsis end a sentence, and keep their marks", () => {
  const text = "Tu viens ? Léa attend au coin… Puis elle part.";
  assert.equal(sentenceAround(text, ...at(text, "viens")), "Tu viens ?");
  assert.equal(sentenceAround(text, ...at(text, "attend")), "Léa attend au coin…");
});

test("a line break ends a sentence", () => {
  const text = "Un vers sans point\nun autre vers ici\n\nPuis la prose.";
  assert.equal(sentenceAround(text, ...at(text, "autre")), "un autre vers ici");
  assert.equal(sentenceAround(text, ...at(text, "sans")), "Un vers sans point");
  assert.equal(sentenceAround(text, ...at(text, "prose")), "Puis la prose.");
});

test("a text with no punctuation over 300 chars gives 300 chars holding the word", () => {
  const filler = "mot ".repeat(120); // 480 characters, no sentence end
  const text = `${filler}bibliothèque ${filler}`;
  const [start, end] = at(text, "bibliothèque");
  const sentence = sentenceAround(text, start, end);
  assert.ok(sentence.length <= 300, `${sentence.length} characters`);
  assert.ok(sentence.length >= 295, `${sentence.length} characters`);
  assert.ok(sentence.includes("bibliothèque"));
  assert.ok(text.includes(sentence));
});

test("a long sentence keeps a word near either of its ends, and a shorter max is kept", () => {
  const text = `Camille ${"lit ".repeat(100)}la fin.`;
  const first = sentenceAround(text, 0, 7);
  assert.ok(first.startsWith("Camille") && first.length <= 300);
  const [start, end] = at(text, "fin");
  const last = sentenceAround(text, start, end);
  assert.ok(last.endsWith("la fin.") && last.length <= 300);
  const short = sentenceAround(text, start, end, 40);
  assert.ok(short.length <= 40 && short.includes("fin"));
});

test("a word at the very start or end", () => {
  const text = "Bonjour tout le monde";
  assert.equal(sentenceAround(text, 0, 7), "Bonjour tout le monde");
  assert.equal(sentenceAround(text, ...at(text, "monde")), "Bonjour tout le monde");
  assert.equal(sentenceAround("Fin.", 0, 3), "Fin.");
});

test("an empty or missing text gives an empty sentence", () => {
  assert.equal(sentenceAround("", 0, 0), "");
  assert.equal(sentenceAround(undefined, 0, 0), "");
});
