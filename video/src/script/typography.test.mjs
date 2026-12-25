import assert from "node:assert/strict";
import { test } from "node:test";
import { typeset } from "./typography.mjs";

test("French signs never start or end a line alone", () => {
  assert.equal(typeset("« Oui » puis « non » ? Voici :"), "«\u00a0Oui\u00a0» puis «\u00a0non\u00a0»\u00a0? Voici\u00a0:");
});

test("apostrophes are curled", () => {
  assert.equal(typeset("L'imparfait"), "L\u2019imparfait");
});

test("the rest is left as it is", () => {
  assert.equal(typeset("Paul arrive. Voilà."), "Paul arrive. Voilà.");
});

test("a small word never hangs at the end of a line", () => {
  assert.equal(typeset("Je lisais quand le téléphone a sonné."), "Je\u00a0lisais quand le\u00a0téléphone a\u00a0sonné.");
  assert.equal(typeset("« le téléphone »"), "«\u00a0le\u00a0téléphone\u00a0»");
  assert.equal(typeset("Il dormait ou Claire a dormi ?"), "Il\u00a0dormait ou\u00a0Claire a\u00a0dormi\u00a0?");
  assert.equal(typeset("Quand Paul est arrivé"), "Quand Paul est\u00a0arrivé");
  assert.equal(typeset("tu y es, j'y vais"), "tu\u00a0y\u00a0es, j\u2019y\u00a0vais");
  assert.equal(typeset("ou si j'avais"), "ou\u00a0si\u00a0j\u2019avais");
  assert.equal(typeset("un groupe avec de : une chose"), "un\u00a0groupe avec\u00a0de\u00a0: une\u00a0chose");
  assert.equal(typeset("Il parle bien."), "Il\u00a0parle bien.");
});
