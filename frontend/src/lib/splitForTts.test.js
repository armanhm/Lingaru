import test from "node:test";
import assert from "node:assert/strict";
import { splitForTts, TTS_MAX_CHARS } from "./splitForTts.js";

const squash = (s) => s.replace(/\s+/g, " ").trim();

test("short text comes back as one chunk, untouched", () => {
  assert.deepEqual(splitForTts("Bonjour."), ["Bonjour."]);
  assert.deepEqual(splitForTts(""), [""]);
  const exact = "a".repeat(TTS_MAX_CHARS);
  assert.deepEqual(splitForTts(exact), [exact]);
});

test("long text is cut at sentence ends and no chunk passes the limit", () => {
  const sentence = "Je vais au marché tous les samedis matin. ";
  const text = sentence.repeat(60);
  const chunks = splitForTts(text);
  assert.ok(chunks.length > 1);
  for (const c of chunks) {
    assert.ok(c.length <= TTS_MAX_CHARS, `chunk of ${c.length}`);
    assert.ok(c.endsWith("."), "cut at a sentence end");
  }
  assert.equal(squash(chunks.join(" ")), squash(text));
});

test("keeps French accents and typographic punctuation", () => {
  const text = "Où est l'été ? Là-bas… Écoute ! ".repeat(10);
  const chunks = splitForTts(text, 50);
  for (const c of chunks) assert.ok(c.length <= 50);
  assert.equal(squash(chunks.join(" ")), squash(text));
});

test("a single sentence longer than the limit is hard-cut", () => {
  const text = "mot ".repeat(100);
  const chunks = splitForTts(text, 30);
  for (const c of chunks) assert.ok(c.length <= 30);
  assert.equal(squash(chunks.join("")).replace(/ /g, ""), "mot".repeat(100));
});

test("newlines separate pieces and do not vanish into the text", () => {
  const text = "Titre\n\nPremière ligne.\nDeuxième ligne.";
  const chunks = splitForTts(text, 20);
  for (const c of chunks) assert.ok(c.length <= 20);
  assert.equal(squash(chunks.join(" ")), squash(text));
});

test("punctuation that starts a piece is not dropped", () => {
  const text = "Bonjour.\n\n... Et puis voila ! ?! Fin.";
  const chunks = splitForTts(text, 20);
  assert.equal(squash(chunks.join(" ")), squash(text));
});

test("custom limit is respected", () => {
  assert.deepEqual(splitForTts("Un. Deux. Trois.", 6), ["Un.", "Deux.", "Trois."]);
});
