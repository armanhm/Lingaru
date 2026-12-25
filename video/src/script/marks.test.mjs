import assert from "node:assert/strict";
import { test } from "node:test";
import { markDifference, markOptions, parseMarks, plainText, unbrokenText } from "./marks.mjs";

test("a mark takes the scene's idea when it names none", () => {
  assert.deepEqual(parseMarks("Il pleuv[ait].", "imparfait"), [
    { text: "Il pleuv", idea: null },
    { text: "ait", idea: "imparfait" },
    { text: ".", idea: null },
  ]);
});

test("a mark can name its own idea", () => {
  assert.deepEqual(parseMarks("[A sonné|passe-compose] !", "imparfait"), [
    { text: "A sonné", idea: "passe-compose" },
    { text: " !", idea: null },
  ]);
});

test("a sentence without marks is one plain piece", () => {
  assert.deepEqual(parseMarks("Il pleut."), [{ text: "Il pleut.", idea: null }]);
});

test("plainText is the sentence as it is read", () => {
  assert.equal(
    plainText("Je [lisais|imparfait] quand il [a sonné|passe-compose]."),
    "Je lisais quand il a sonné.",
  );
});

test("unbrokenText holds each mark together, as it is drawn", () => {
  assert.equal(unbrokenText("Nous [avons attendu|passe-compose] le bus."), "Nous avons\u00a0attendu le bus.");
});

test("markDifference marks what differs, and leaves both ends that are the same", () => {
  const marked = (...options) => markDifference(options, "imparfait");
  assert.deepEqual(marked("Claire dormait", "Claire a dormi"), [
    "Claire [dormait|imparfait]",
    "Claire [a dormi|imparfait]",
  ]);
  assert.deepEqual(marked("Nous mangions au restaurant", "Nous avons mangé au restaurant"), [
    "Nous [mangions|imparfait] au restaurant",
    "Nous [avons mangé|imparfait] au restaurant",
  ]);
  assert.deepEqual(marked("Il dort", "Il dort bien"), ["Il [dort|imparfait]", "Il [dort bien|imparfait]"]);
  // An elided word is a word of its own.
  assert.deepEqual(marked("Si j'ai une voiture", "Si j'avais une voiture"), [
    "Si j'[ai|imparfait] une voiture",
    "Si j'[avais|imparfait] une voiture",
  ]);
  assert.deepEqual(marked("Tu y joues", "Tu en joues"), ["Tu [y|imparfait] joues", "Tu [en|imparfait] joues"]);
  // No space comes in after an elided word.
  assert.deepEqual(marked("Je l'ai vu", "Je t'ai vu"), ["Je [l'|imparfait]ai vu", "Je [t'|imparfait]ai vu"]);
  assert.deepEqual(marked("Non", "Oui"), ["[Non|imparfait]", "[Oui|imparfait]"]);
});

test("a question marks what differs, or only the words it names in the right option", () => {
  const scene = {
    options: ["Ne raconte-la-moi pas", "Ne me la raconte pas"],
    answer: 1,
    answerIdea: "avant",
  };
  assert.deepEqual(markOptions(scene), markDifference(scene.options, "avant"));
  assert.deepEqual(markOptions({ ...scene, mark: "me la" }), [
    "Ne [raconte-la-moi|avant] pas",
    "Ne [me la|avant] raconte pas",
  ]);
});

for (const [name, show, message] of [
  ["an unclosed bracket", "Il pleuv[ait.", /not closed/],
  ["a bracket inside a bracket", "Il [pleu[vait]].", /inside another/],
  ["a closing bracket alone", "Il pleuvait].", /closes nothing/],
  ["an empty mark", "Il pleuv[|imparfait].", /empty/],
  ["no idea at all", "Il [pleuvait].", /names no idea/],
]) {
  test(`parseMarks refuses ${name}`, () => {
    assert.throws(() => parseMarks(show), message);
  });
}
