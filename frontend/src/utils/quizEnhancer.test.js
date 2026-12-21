import test from "node:test";
import assert from "node:assert/strict";
import { enhanceQuestions } from "./quizEnhancer.js";

const mcq = (i, prompt, correct, options) => ({
  id: i,
  type: "mcq",
  prompt,
  correct_answer: correct,
  options,
});

const STANDARD = [
  mcq(1, 'What does "le marché" mean?', "market", ["market", "mark", "march", "merchant"]),
  mcq(2, 'What does "la boulangerie" mean?', "bakery", ["bakery", "bank", "library", "butcher"]),
  mcq(3, 'What does "le fromage" mean?', "cheese", ["cheese", "bread", "milk", "butter"]),
  mcq(4, 'What does "la gare" mean?', "station", ["station", "garden", "garage", "gate"]),
  { id: 5, type: "translate", prompt: 'Translate: "I go to the market"', correct_answer: "Je vais au marché" },
  { id: 6, type: "fill_blank", prompt: "Complete", correct_answer: "Nous aimons le fromage français" },
];
const KNOWN_TYPES = ["match_pairs", "odd_one_out", "reorder", "error_detect", "listen_choose"];
const isEnhanced = (q) => KNOWN_TYPES.includes(q.type);

test("fewer than four questions come back unchanged", () => {
  const three = STANDARD.slice(0, 3);
  assert.equal(enhanceQuestions(three), three);
  assert.equal(enhanceQuestions([]).length, 0);
  assert.equal(enhanceQuestions(null), null);
  assert.equal(enhanceQuestions(undefined), undefined);
});

test("keeps every original question in order and adds at most four", () => {
  for (let run = 0; run < 50; run++) {
    const out = enhanceQuestions(STANDARD);
    const originals = out.filter((q) => !isEnhanced(q));
    assert.deepEqual(originals, STANDARD);
    const added = out.length - STANDARD.length;
    assert.ok(added >= 0 && added <= 4, `added ${added}`);
  }
});

test("does not mutate the input array", () => {
  const copy = JSON.parse(JSON.stringify(STANDARD));
  enhanceQuestions(STANDARD);
  assert.deepEqual(STANDARD, copy);
});

test("every generated question has a type, an id and the fields its player needs", () => {
  let seen = new Set();
  for (let run = 0; run < 200; run++) {
    for (const q of enhanceQuestions(STANDARD).filter(isEnhanced)) {
      seen.add(q.type);
      assert.ok(q.id);
      assert.ok(q.correct_answer !== undefined);
      if (q.type === "match_pairs") {
        assert.equal(q.pairs.length, 4);
        for (const p of q.pairs) assert.ok(p.french && p.english);
      }
      if (q.type === "odd_one_out") {
        assert.equal(q.words.length, 4);
        assert.equal(q.words.filter((w) => w.isOdd).length, 1);
        assert.equal(q.words.find((w) => w.isOdd).text, q.correct_answer);
      }
      if (q.type === "reorder") {
        assert.equal([...q.words].join(" "), q.correctSentence);
      }
      if (q.type === "error_detect") {
        assert.equal(q.words.filter((w) => w.isError).length, 1);
        assert.notEqual(q.words.find((w) => w.isError).text, q.correctWord);
      }
      if (q.type === "listen_choose") {
        assert.ok(q.options.includes(q.correct_answer));
        assert.ok(q.word);
      }
    }
  }
  assert.ok(seen.size >= 4, `only saw ${[...seen]}`);
});

test("match_pairs strips the Translate prefix and quotes from translate questions", () => {
  const qs = [
    { id: 1, type: "translate", prompt: 'Translate: "the cat"', correct_answer: "le chat" },
    { id: 2, type: "translate", prompt: 'Translate: "the dog"', correct_answer: "le chien" },
    { id: 3, type: "translate", prompt: 'Translate: "the bird"', correct_answer: "l'oiseau" },
    { id: 4, type: "translate", prompt: 'Translate: "the fish"', correct_answer: "le poisson" },
  ];
  let found = null;
  for (let run = 0; run < 100 && !found; run++) {
    found = enhanceQuestions(qs).find((q) => q.type === "match_pairs");
  }
  assert.ok(found);
  assert.deepEqual(found.pairs.map((p) => p.english).sort(), ["the bird", "the cat", "the dog", "the fish"]);
  assert.ok(found.pairs.some((p) => p.french === "l'oiseau"));
});

test("video questions are never turned into pairs or odd-one-out", () => {
  const qs = STANDARD.map((q) => ({ ...q, prompt: `[VIDEO] ${q.prompt}` }));
  for (let run = 0; run < 100; run++) {
    const types = enhanceQuestions(qs).filter(isEnhanced).map((q) => q.type);
    assert.ok(!types.includes("match_pairs"));
    assert.ok(!types.includes("odd_one_out"));
  }
});

test("malformed questions never throw: the originals come back", () => {
  const broken = [{ id: 1 }, { id: 2 }, { id: 3, prompt: null }, { id: 4, options: "nope", prompt: "x" }];
  let out;
  assert.doesNotThrow(() => {
    out = enhanceQuestions(broken);
  });
  assert.deepEqual(out.filter((q) => !isEnhanced(q)), broken);
});

test("accented and unicode answers pass through whole", () => {
  const qs = [
    { id: 1, type: "fill_blank", prompt: "a", correct_answer: "Où est l'église d'à côté" },
    { id: 2, type: "fill_blank", prompt: "b", correct_answer: "Ça fait déjà très longtemps" },
    { id: 3, type: "fill_blank", prompt: "c", correct_answer: "Elle est allée à Noël" },
    { id: 4, type: "fill_blank", prompt: "d", correct_answer: "Il pleut à Genève aujourd'hui" },
  ];
  for (let run = 0; run < 50; run++) {
    const re = enhanceQuestions(qs).find((q) => q.type === "reorder");
    if (re) assert.ok(qs.some((q) => q.correct_answer === re.correctSentence));
  }
});
