import test from "node:test";
import assert from "node:assert/strict";
import { markWords } from "./markWords.js";

const joined = (segments) => segments.map((s) => s.value).join("");
const words = (segments) => segments.filter((s) => s.type === "word");

const ARTICLE =
  "À Lyon, une bibliothèque de quartier reste ouverte la nuit. Les étudiants viennent y réviser au chaud.\n\n" +
  "« Le soir, c'est plus calme », explique une habituée. La Bibliothèque veut emprunter l’idée à effet de serre.";

test("markWords keeps the text identical", () => {
  const cases = [
    [ARTICLE, [{ text: "bibliothèque", meaning: "library" }, { text: "réviser", meaning: "to revise" }]],
    [ARTICLE, [{ text: "à effet de serre", meaning: "greenhouse" }, { text: "effet", meaning: "effect" }]],
    [ARTICLE, [{ text: "absent", meaning: "missing" }]],
    [ARTICLE, []],
    ["", [{ text: "mot", meaning: "word" }]],
    ["mot", [{ text: "mot", meaning: "word" }]],
    ["Un (mot) [rare] + ? *", [{ text: "(mot)", meaning: "x" }, { text: "+ ?", meaning: "y" }, { text: "*", meaning: "z" }]],
  ];
  for (const [text, items] of cases) {
    const segments = markWords(text, items);
    assert.equal(joined(segments), text);
    for (const s of segments) assert.ok(s.value.length > 0, "no empty segment");
  }
});

test("markWords: first occurrence, case-insensitive, whole words", () => {
  const segments = markWords(ARTICLE, [{ text: "Bibliothèque", meaning: "library" }, { text: "nuit", meaning: "night" }]);
  const marked = words(segments);
  // "bibliothèque" occurs twice; only the first is marked, in the text's own case.
  assert.equal(marked.length, 2);
  assert.deepEqual(marked[0], { type: "word", value: "bibliothèque", meaning: "library", index: 0 });
  assert.deepEqual(marked[1], { type: "word", value: "nuit", meaning: "night", index: 1 });
  assert.equal(segments.indexOf(marked[0]) < segments.indexOf(marked[1]), true);

  // Whole words only: "chaud" is not marked inside "chauds" or "échaudé".
  assert.equal(words(markWords("Les échaudés ont chauds, puis chaud.", [{ text: "chaud", meaning: "warm" }]))[0].value, "chaud");
  const inside = markWords("Les échaudés ont chauds.", [{ text: "chaud", meaning: "warm" }]);
  assert.equal(words(inside).length, 0);
  // An accented letter is part of the word: "révis" is not marked inside "réviser".
  assert.equal(words(markWords(ARTICLE, [{ text: "révis", meaning: "x" }])).length, 0);
  // An apostrophe ends a word: "idée" is found in "l’idée", and "l'idée" matches either apostrophe.
  assert.equal(words(markWords(ARTICLE, [{ text: "idée", meaning: "idea" }]))[0].value, "idée");
  assert.equal(words(markWords(ARTICLE, [{ text: "l'idée", meaning: "the idea" }]))[0].value, "l’idée");
});

test("markWords: phrases before single words, missing words ignored", () => {
  const items = [
    { text: "effet", meaning: "effect" },
    { text: "à effet de serre", meaning: "greenhouse" },
    { text: "introuvable", meaning: "not there" },
    { text: "  ", meaning: "blank" },
    { text: "habituée", meaning: "a regular" },
  ];
  const segments = markWords(ARTICLE, items);
  assert.equal(joined(segments), ARTICLE);
  const marked = words(segments);
  assert.deepEqual(
    marked.map((w) => [w.value, w.index]),
    [
      ["habituée", 4],
      ["à effet de serre", 1],
    ],
  );
  // The single word inside the phrase is not marked again, and nothing overlaps.
  assert.equal(marked.some((w) => w.value === "effet"), false);
});

test("markWords: a phrase does not run across a paragraph break", () => {
  const text = "Il fait chaud\n\nau soleil. Il fait chaud au soleil.";
  const segments = markWords(text, [{ text: "chaud au soleil", meaning: "hot in the sun" }]);
  assert.equal(joined(segments), text);
  const [word] = words(segments);
  assert.equal(word.value, "chaud au soleil");
  assert.equal(text.indexOf(word.value), text.lastIndexOf("chaud au soleil"));
});

test("markWords: one mark per item text, and an item without text is skipped", () => {
  const segments = markWords("Le pont, le pont.", [
    { text: "le pont", meaning: "the bridge" },
    { text: "Le Pont", meaning: "again" },
    { meaning: "no text" },
  ]);
  assert.deepEqual(words(segments).map((w) => [w.value, w.index]), [["Le pont", 0]]);
});

test("markWords: text and items in different Unicode forms still match, and the text stays as given", () => {
  const nfd = (s) => s.normalize("NFD");
  // An item written decomposed (e + combining acute) finds the composed word.
  const composed = "Le café est chaud.";
  const one = markWords(composed, [{ text: nfd("café"), meaning: "coffee" }, { text: "chaud", meaning: "hot" }]);
  assert.equal(joined(one), composed);
  assert.deepEqual(words(one).map((w) => w.value), ["café", "chaud"]);

  // A decomposed text: the marks are its own slices, at the right places
  // after the longer decomposed letters, and the text is unchanged.
  const decomposed = nfd("Élodie a réservé un café près de l'église, puis un thé.");
  const two = markWords(decomposed, [
    { text: "café", meaning: "coffee" },
    { text: "thé", meaning: "tea" },
    { text: nfd("l'église"), meaning: "the church" },
  ]);
  assert.equal(joined(two), decomposed);
  assert.deepEqual(words(two).map((w) => w.value), [nfd("café"), nfd("l'église"), nfd("thé")]);
  // An accent mark is part of the word: "caf" is not found inside a decomposed "café".
  assert.equal(words(markWords(decomposed, [{ text: "caf", meaning: "x" }])).length, 0);
});
