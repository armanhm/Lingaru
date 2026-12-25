import assert from "node:assert/strict";
import { test } from "node:test";
import { bigSize, bigTexts, joinerOf, labelsOf, lookOf, sentencesOf } from "./layout.mjs";
import { MIN_TEXT, SHAPES } from "./theme.mjs";

const question = {
  type: "question",
  options: ["Nous mangions au restaurant", "Nous avons mangé au restaurant"],
  answerIdea: "imparfait",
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

test("a rule is measured by the label its video gives the idea", () => {
  const ideas = { y: { label: "y" } };
  assert.equal(bigTexts({ type: "rule", idea: "y" }, lookOf("rule", SHAPES["16x9"]), ideas)[0].text, "y");
});

test("a note under a sentence takes its room from it", () => {
  const height = (note) =>
    bigTexts({ type: "both", lines: ["J'y vais."], show: "J'[y|y] vais.", note }, lookOf("both", SHAPES["9x16"]))[0].height;
  assert.ok(height("Avec un objet, sortir prend avoir.") < height());
});

test("both sentences of a swap and of a mistake have room", () => {
  const swap = { type: "swap", idea: "y", from: "Je pense [à mon examen].", to: "J'[y] pense.", translation: "I am." };
  const mistake = { type: "mistake", idea: "y", wrong: "si j'aurais le temps", right: "si j'[avais] le temps" };
  for (const scene of [swap, mistake]) {
    for (const shape of Object.values(SHAPES)) {
      const texts = bigTexts(scene, lookOf(scene.type, shape));
      assert.equal(texts.map(({ text }) => text).join("\n").split("\n").length, 2);
      assert.ok(texts.every(({ height }) => height > 100));
    }
  }
});

test("each spoken sentence of a scene for both ideas starts a line of its own", () => {
  const scene = { type: "both", lines: ["J'y vais lundi.", "J'en reviens."], show: "J'[y|y] vais lundi. J'[en|en] reviens." };
  assert.deepEqual(sentencesOf(scene), ["J'[y|y] vais lundi.", "J'[en|en] reviens."]);
  assert.equal(bigTexts(scene, lookOf("both", SHAPES["9x16"]))[0].text, "J'y vais lundi.\nJ'en reviens.");
  // One line stays whole, whatever its punctuation.
  assert.deepEqual(sentencesOf({ lines: ["Lyon ? J'y vais."], show: "Lyon ? J'[y|y] vais." }), ["Lyon ? J'[y|y] vais."]);
});

test("the two forms of a hook are joined by the word the voice says", () => {
  const joiner = (line) => joinerOf({ lines: [line], options: ["J'[ai|a] mangé", "Je [suis|b] parti"] });
  assert.equal(joiner("J'ai mangé, et je suis parti."), "et");
  assert.equal(joiner("J'ai mangé, ou je suis parti ?"), "ou");
  assert.equal(joiner("J'ai mangé. Puis je suis parti."), null);
});

// The labels of a scene for both ideas, in portrait, where there is least room.
function labels(first, second) {
  const ideas = { a: { id: "a", ...first }, b: { id: "b", ...second } };
  const scene = { type: "both", lines: ["Un. Deux."], show: "[Un|a]. [Deux|b]." };
  return labelsOf(scene, lookOf("both", SHAPES["9x16"]), ideas).map(({ text, fits }) => [text, fits]);
}

test("the names under or over two signs must not meet", () => {
  const point = { label: "passé composé", sign: "point" };
  assert.deepEqual(labels({ label: "imparfait", sign: "bar" }, point), [["imparfait", true], ["passé composé", true]]);
  assert.deepEqual(labels({ label: "plus-que-parfait", sign: "bar" }, point)[0], ["plus-que-parfait", false]);
  const [avoir] = labels({ label: "le verbe auxiliaire avoir", sign: "act" }, { label: "être", sign: "move" });
  assert.deepEqual(avoir, ["le verbe auxiliaire avoir", false]);
});

test("a name must not run into the ring or the imagined road", () => {
  const out = { label: "en", sign: "out" };
  assert.deepEqual(labels({ label: "y", sign: "in" }, out), [["y", true], ["en", true]]);
  assert.equal(labels({ label: "le pronom y", sign: "in" }, out)[0][1], false);
  const open = { label: "si + présent", sign: "open" };
  assert.deepEqual(labels(open, { label: "si + imparfait", sign: "imagined" }), [["si + présent", true], ["si + imparfait", true]]);
  assert.equal(labels(open, { label: "si + plus-que-parfait", sign: "imagined" })[1][1], false);
});

test("a name alone must stay inside the panel", () => {
  const fits = (label) =>
    labelsOf({ type: "example", idea: "a" }, lookOf("example", SHAPES["9x16"]), { a: { label, sign: "act" } })[0].fits;
  assert.equal(fits("plus-que-parfait"), true);
  assert.equal(fits("le plus-que-parfait et le reste"), false);
});

test("the names of a near and of a later future have room on one line", () => {
  assert.deepEqual(labels({ label: "futur proche", sign: "soon" }, { label: "futur simple", sign: "later" }), [
    ["futur proche", true],
    ["futur simple", true],
  ]);
});
