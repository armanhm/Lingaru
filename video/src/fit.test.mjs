import assert from "node:assert/strict";
import { test } from "node:test";
import { countLines, fitText, labelWidth } from "./fit.mjs";
import { MIN_TEXT } from "./theme.mjs";

test("big text is as big as its room allows", () => {
  assert.equal(fitText("Oui.", { width: 800, height: 400, max: 160 }), 160);
  const narrow = fitText("Le téléphone a sonné.", { width: 600, height: 400, max: 160 });
  assert.ok(narrow < 160 && narrow > MIN_TEXT);
});

test("a sentence of 90 characters fits in portrait, above the smallest size", () => {
  const long = "Nous attendions le train depuis une heure quand la pluie a commencé à tomber sur le quai.";
  assert.ok(fitText(long, { width: 824, height: 700, max: 150 }) >= 60);
});

test("text is never smaller than the smallest size, whatever its length", () => {
  assert.equal(fitText("mot ".repeat(400), { width: 400, height: 200, max: 150 }), MIN_TEXT);
});

test("a word never overruns its room, and wide letters count for more", () => {
  // Measured in the browser: "composé" is 4.30 times its size at this weight.
  assert.ok(fitText("composé", { width: 824, height: 900, max: 400 }) <= 824 / 4.3);
  const room = { width: 500, height: 900, max: 400 };
  assert.ok(fitText("mammouth", room) < fitText("illicite", room));
});

test("a new line in a text is a new line on the screen", () => {
  assert.equal(countLines("Oui.\nNon.", 800, 100), 2);
  assert.equal(countLines("Oui. Non.", 800, 100), 1);
});

test("an article counts as one word with its noun", () => {
  const room = { width: 500, height: 900, max: 400 };
  assert.equal(fitText("Le téléphone", room), fitText("Le\u00a0téléphone", room));
  assert.ok(fitText("Le téléphone", room) < fitText("téléphone", room));
});

test("a line fewer is worth a slightly smaller size", () => {
  // Two lines would allow 140; one line, a little smaller, reads better.
  const one = fitText("Léa dormait", { width: 672, height: 400, max: 140 });
  assert.ok(one < 140 && one >= 100);
  assert.equal(one, fitText("Léa\u00a0dormait", { width: 672, height: 400, max: 140 }));
  // Not when the text would become much smaller.
  assert.equal(fitText("Le téléphone sonnait", { width: 700, height: 400, max: 100 }), 100);
});

test("a label is never wider than it is measured, and not much narrower", () => {
  // Measured in the browser, at 60 px.
  for (const [text, width] of [["passé composé", 441], ["si + imparfait", 365], ["plus-que-parfait", 466], ["avoir", 140]]) {
    const measured = labelWidth(text, 60);
    assert.ok(measured >= width && measured < 1.15 * width, `${text}: ${measured}`);
  }
});
