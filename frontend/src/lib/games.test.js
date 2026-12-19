import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  scrambleLetters, findLetter, sameWord, pickBlanks, buildSpeedQuestions,
  buildPairCards, pairScore, heardRight, listeningHint, formatClock,
} from "./games.js";

const seq = (...values) => { let i = 0; return () => values[i++ % values.length]; };
const words = [
  { french: "la gare", english: "station" },
  { french: "le pont", english: "bridge" },
  { french: "la rue", english: "street" },
  { french: "le port", english: "harbour" },
];

describe("games", () => {
  test("scrambleLetters is a permutation and not the original when it can be", () => {
    const out = scrambleLetters("gare", seq(0, 0.9, 0.3, 0.6, 0.1));
    assert.deepEqual([...out].sort(), ["a", "e", "g", "r"]);
    assert.notEqual(out.join(""), "gare");
  });

  test("findLetter prefers an exact tile, then an accent-folded one", () => {
    assert.equal(findLetter(["e", "é", "t"], [0], "e"), 1);
    assert.equal(findLetter(["é", "e"], [], "e"), 1);
    assert.equal(findLetter(["é"], [], "e"), 0);
    assert.equal(findLetter(["a"], [], "z"), -1);
  });

  test("sameWord ignores case, accents and spaces around", () => {
    assert.ok(sameWord("Demenager ", "déménager"));
    assert.ok(!sameWord("demenage", "déménager"));
  });

  test("pickBlanks keeps the first letter and blanks about 40 percent", () => {
    const b = pickBlanks("bonjour", () => 0.5);
    assert.equal(b.length, 2);
    assert.ok(!b.includes(0));
    assert.deepEqual(b, [...b].sort((x, y) => x - y));
    assert.deepEqual(pickBlanks("le", () => 0.5), [1]);
    assert.equal(pickBlanks("ami", () => 0.5).length, 1);
  });

  test("buildSpeedQuestions: wrongRatio 0 is all right, 1 is all wrong", () => {
    const right = buildSpeedQuestions(words, 4, { wrongRatio: 0, random: () => 0.5 });
    assert.equal(right.length, 4);
    assert.ok(right.every((q) => q.isCorrect && q.shown === q.english));
    const wrong = buildSpeedQuestions(words, 4, { wrongRatio: 1, random: () => 0.5 });
    assert.ok(wrong.every((q) => !q.isCorrect && q.shown !== q.english));
    assert.ok(wrong.every((q) => q.vocab.english === q.english));
  });

  test("buildPairCards gives two cards per pair", () => {
    const cards = buildPairCards(words, 3, () => 0.5);
    assert.equal(cards.length, 6);
    for (const id of [0, 1, 2]) {
      const pair = cards.filter((c) => c.pairId === id);
      assert.deepEqual(pair.map((c) => c.lang).sort(), ["en", "fr"]);
    }
  });

  test("pairScore adds the bonus for few moves", () => {
    assert.deepEqual(pairScore(6, 6), { score: 10, total: 12 });
    assert.deepEqual(pairScore(6, 20), { score: 6, total: 12 });
  });

  test("heardRight takes the word with or without its article", () => {
    assert.ok(heardRight("ecole", { french: "l'école" }));
    assert.ok(heardRight("l'ecole", { french: "l'école" }));
    assert.ok(!heardRight("ecoles", { french: "l'école" }));
  });

  test("listeningHint shows the first letter, then the last too", () => {
    assert.equal(listeningHint("maison", 0), null);
    assert.deepEqual(listeningHint("maison", 1), { pattern: "m_____", length: 6 });
    assert.equal(listeningHint("maison", 2).pattern, "m____n");
    assert.equal(listeningHint("maison", 5).pattern, "m____n");
  });

  test("listeningHint of an empty word is an empty hint", () => {
    assert.deepEqual(listeningHint("", 1), { pattern: "", length: 0 });
    assert.deepEqual(listeningHint("", 2), { pattern: "", length: 0 });
  });

  test("formatClock is m:ss", () => {
    assert.equal(formatClock(65), "1:05");
    assert.equal(formatClock(0), "0:00");
  });
});
