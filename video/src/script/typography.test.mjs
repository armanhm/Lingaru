import assert from "node:assert/strict";
import { test } from "node:test";
import { typeset } from "./typography.mjs";

test("French signs never start or end a line alone", () => {
  assert.equal(typeset("« Oui » ou « non » ? Voici :"), "«\u00a0Oui\u00a0» ou «\u00a0non\u00a0»\u00a0? Voici\u00a0:");
});

test("apostrophes are curled", () => {
  assert.equal(typeset("L'imparfait"), "L\u2019imparfait");
});

test("the rest is left as it is", () => {
  assert.equal(typeset("Paul est arrivé. Voilà."), "Paul est arrivé. Voilà.");
});

test("a small word never hangs at the end of a line", () => {
  assert.equal(typeset("Je lisais quand le téléphone a sonné."), "Je\u00a0lisais quand le\u00a0téléphone a\u00a0sonné.");
  assert.equal(typeset("« le téléphone »"), "«\u00a0le\u00a0téléphone\u00a0»");
  assert.equal(typeset("Il parle bien."), "Il\u00a0parle bien.");
});
