import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  scrambleLetters, findLetter, sameWord, pickBlanks, buildSpeedQuestions,
  buildPairCards, pairScore, heardRight, listeningHint, formatClock, tileLayout,
  compareWord, compareBlanks, heardWord, closer,
  gameMistake, pairMistake, uniqueMistakes, GAME_MISTAKE_TYPE,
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

  test("compareWord: exact, case only, accent only, wrong", () => {
    assert.equal(compareWord("hôpital", "hôpital"), "exact");
    assert.equal(compareWord(" Jardin ", "jardin"), "exact");
    assert.equal(compareWord("ÉCOLE", "école"), "exact");
    assert.equal(compareWord("hopital", "hôpital"), "accent");
    assert.equal(compareWord("Ecole", "école"), "accent");
    assert.equal(compareWord("élève", "élevé"), "accent");
    assert.equal(compareWord("hopitale", "hôpital"), "wrong");
    assert.equal(compareWord("", "hôpital"), "wrong");
  });

  test("compareWord takes an accent typed as a combining mark as the same letter", () => {
    assert.equal(compareWord("e\u0301cole", "\u00e9cole"), "exact");
  });

  test("closer keeps the better of two comparisons", () => {
    assert.equal(closer("wrong", "accent"), "accent");
    assert.equal(closer("accent", "exact"), "exact");
    assert.equal(closer("wrong", "wrong"), "wrong");
  });

  test("heardWord compares with or without the article and keeps the closer", () => {
    assert.equal(heardWord("hôpital", { french: "l'hôpital" }), "exact");
    assert.equal(heardWord("l'hôpital", { french: "l'hôpital" }), "exact");
    assert.equal(heardWord("hopital", { french: "l'hôpital" }), "accent");
    assert.equal(heardWord("hopitaux", { french: "l'hôpital" }), "wrong");
  });

  test("compareBlanks: the worst blank decides", () => {
    const target = "hôpital";
    assert.equal(compareBlanks({ 1: "ô", 4: "t" }, target, [1, 4]), "exact");
    assert.equal(compareBlanks({ 1: "O", 4: "t" }, target, [1, 4]), "accent");
    assert.equal(compareBlanks({ 1: "o", 4: "x" }, target, [1, 4]), "wrong");
    assert.equal(compareBlanks({ 1: "ô" }, target, [1, 4]), "wrong");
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

  // The row widths measured in the exercise card: 190 px on a 256 px phone,
  // 254 px at 320 px, 324 px at 390 px, 488 px from sm.
  test("tileLayout keeps the full size and room when the word fits", () => {
    assert.deepEqual(tileLayout(5, 488), { perLine: 5, lines: 1, size: 44, gap: 8 });
    assert.deepEqual(tileLayout(9, 488), { perLine: 9, lines: 1, size: 44, gap: 8 });
  });

  test("tileLayout shrinks a word onto one line, never below its tappable minimum", () => {
    // 10 letters at 390 px: one line at 28 px or more (28 is for words up to 10 letters).
    const ten = tileLayout(10, 324);
    assert.equal(ten.lines, 1);
    assert.ok(ten.size >= 28 && ten.size < 44);
    // 7 letters at 320 px: one line.
    assert.equal(tileLayout(7, 254).lines, 1);
    // Longer than 10 letters: 32 px is the floor.
    const eleven = tileLayout(11, 488);
    assert.equal(eleven.lines, 1);
    assert.ok(eleven.size >= 32);
  });

  test("tileLayout splits a word that cannot fit into balanced lines, never 12 and 1", () => {
    // travailler at 320 px and at 256 px: 5 and 5.
    assert.deepEqual(tileLayout(10, 254), { perLine: 5, lines: 2, size: 44, gap: 8 });
    const small = tileLayout(10, 190);
    assert.equal(small.perLine, 5);
    assert.equal(small.lines, 2);
    assert.ok(small.size >= 28);
    // réfrigérateur (13) at 320 px: 7 and 6.
    assert.equal(tileLayout(13, 254).perLine, 7);
    assert.equal(tileLayout(13, 254).lines, 2);
    // quatre-vingt-dix (16), the longest word the game can serve: at 320 px
    // three lines (6, 6, 4); at 256 px, where 32 px allows 5 a line, four of 4.
    assert.deepEqual({ ...tileLayout(16, 254), size: undefined }, { perLine: 6, lines: 3, size: undefined, gap: 4 });
    const longest = tileLayout(16, 190);
    assert.equal(longest.perLine, 4);
    assert.equal(longest.lines, 4);
    assert.ok(longest.size >= 32);
    // Every size fits its line.
    for (const [n, w] of [[10, 254], [10, 190], [13, 254], [16, 190], [16, 254]]) {
      const { perLine, size, gap } = tileLayout(n, w);
      assert.ok(perLine * size + (perLine - 1) * gap <= w + 0.01, `${n} in ${w}`);
    }
  });

  test("tileLayout with no width known (before layout) draws one line at full size", () => {
    assert.deepEqual(tileLayout(8, 0), { perLine: 8, lines: 1, size: 44, gap: 8 });
  });

  test("formatClock is m:ss", () => {
    assert.equal(formatClock(65), "1:05");
    assert.equal(formatClock(0), "0:00");
  });
});

describe("game mistakes", () => {
  const gare = { id: 7, french: "la gare", english: "station", target: "gare" };

  test("a right answer, mostly right included, is no mistake", () => {
    assert.equal(gameMistake("word_scramble", { item: gare, correct: true }), null);
    assert.equal(gameMistake("word_scramble", { item: gare, correct: true, accent: true }), null);
    assert.equal(gameMistake("nope", { item: gare, correct: false }), null);
  });

  test("a spelling game gives the word asked, what was written and the word", () => {
    for (const game of ["word_scramble", "missing_letter"]) {
      assert.deepEqual(gameMistake(game, { item: gare, correct: false, given: "gera" }), {
        vocabulary_id: 7, prompt: "station", user_answer: "gera", correct_answer: "gare", mistake_type: "spelling",
      });
    }
    // Time up with nothing built: an empty answer.
    assert.equal(gameMistake("word_scramble", { item: gare, correct: false, timedOut: true }).user_answer, "");
  });

  test("listening takes the guess; gender snap the form chosen", () => {
    assert.deepEqual(gameMistake("listening_challenge", { item: gare, correct: false, guess: "garre" }), {
      vocabulary_id: 7, prompt: "station", user_answer: "garre", correct_answer: "gare", mistake_type: "spelling",
    });
    const chat = { id: 3, french: "le chat", english: "cat" };
    assert.deepEqual(gameMistake("gender_snap", { item: chat, correct: false, chose: "la", given: "la chat" }), {
      vocabulary_id: 3, prompt: "cat", user_answer: "la chat", correct_answer: "le chat", mistake_type: "gender",
    });
  });

  test("speed round: a wrong meaning taken, or the right one turned down", () => {
    const vocab = { id: 9, french: "le pont", english: "bridge" };
    const taken = { french: "le pont", english: "bridge", shown: "street", isCorrect: false, vocab };
    const refused = { ...taken, shown: "bridge", isCorrect: true };
    assert.deepEqual(gameMistake("speed_round", { item: taken, correct: false, saidTrue: true }), {
      vocabulary_id: 9, prompt: "le pont", user_answer: "street", correct_answer: "bridge", mistake_type: "meaning",
    });
    assert.equal(gameMistake("speed_round", { item: refused, correct: false, saidTrue: false }).user_answer, "");
  });

  test("match pairs: a French card turned with the wrong English one", () => {
    const pont = { id: "fr-0", lang: "fr", text: "le pont", vocab: { id: 9, english: "bridge" } };
    const street = { id: "en-1", lang: "en", text: "street", vocab: { id: 4, english: "street" } };
    const rue = { id: "fr-1", lang: "fr", text: "la rue", vocab: { id: 4, english: "street" } };
    const expected = {
      vocabulary_id: 9, prompt: "le pont", user_answer: "street", correct_answer: "bridge", mistake_type: "meaning",
    };
    assert.deepEqual(pairMistake(pont, street), expected);
    assert.deepEqual(pairMistake(street, pont), expected);
    // Two French cards: a slip of memory, not of meaning.
    assert.equal(pairMistake(pont, rue), null);
  });

  test("uniqueMistakes keeps a word once, drops nothing-to-learn entries and clips long text", () => {
    const a = { vocabulary_id: 1, prompt: "", user_answer: "x", correct_answer: "gare", mistake_type: "spelling" };
    const b = { ...a, user_answer: "y" };
    const c = { vocabulary_id: null, prompt: "", user_answer: "la chat", correct_answer: "le chat", mistake_type: "gender" };
    const d = { ...c, correct_answer: " Le Chat " };
    const blank = { ...c, correct_answer: " " };
    const long = { ...c, correct_answer: "le chien", user_answer: "z".repeat(400) };
    const out = uniqueMistakes([a, null, b, c, d, blank, long]);
    assert.deepEqual(out.map((m) => m.user_answer.slice(0, 7)), ["x", "la chat", "zzzzzzz"]);
    assert.equal(out[2].user_answer.length, 300);
  });

  test("every game has its type, as the server checks", () => {
    assert.deepEqual(GAME_MISTAKE_TYPE, {
      word_scramble: "spelling",
      missing_letter: "spelling",
      listening_challenge: "spelling",
      gender_snap: "gender",
      speed_round: "meaning",
      match_pairs: "meaning",
    });
  });
});
