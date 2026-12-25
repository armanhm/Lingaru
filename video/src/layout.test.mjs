import assert from "node:assert/strict";
import { test } from "node:test";
import { bigSize, bigTexts, lookOf } from "./layout.mjs";
import { MIN_TEXT, SHAPES } from "./theme.mjs";

const question = {
  type: "question",
  options: ["Nous mangions au restaurant", "Nous avons mangé au restaurant"],
  answerTense: "imparfait",
};

test("the options are measured as they are drawn, with the marked words held together", () => {
  for (const shape of Object.values(SHAPES)) {
    const texts = bigTexts(question, lookOf("question", shape)).map(({ text }) => text);
    assert.deepEqual(texts, ["Nous mangions au restaurant", "Nous avons\u00a0mangé au restaurant"]);
  }
});

test("text in every scene is at least as big as the smallest size allowed", () => {
  for (const shape of Object.values(SHAPES)) {
    assert.ok(bigSize(question, lookOf("question", shape)) >= MIN_TEXT);
  }
});

test("a context takes its room from the options", () => {
  const height = (scene) => bigTexts(scene, lookOf("question", SHAPES["9x16"]))[0].height;
  assert.ok(height({ ...question, context: "Hier soir\u2026" }) < height(question));
});

test("a translation of two lines leaves less room for the sentence", () => {
  const height = (translation) =>
    bigTexts({ type: "example", show: "Il pleuv[ait].", translation }, lookOf("example", SHAPES["9x16"]))[0].height;
  assert.ok(height("It was raining all day long and I was still reading.") < height("It was raining."));
});
