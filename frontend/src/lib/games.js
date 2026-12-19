// Round logic of the mini-games, pure and shared with the chat widgets.
// Every random choice takes `random` so tests can fix it.

import { foldText, shuffle, stripArticle } from "./text.js";

// The letters shuffled; reshuffled up to 10 times while equal to the original.
export function scrambleLetters(target, random = Math.random) {
  const letters = target.split("");
  let scrambled = shuffle(letters, random);
  let attempts = 0;
  while (scrambled.join("") === letters.join("") && attempts < 10) {
    scrambled = shuffle(letters, random);
    attempts++;
  }
  return scrambled;
}

// The first unused tile equal to `key` ignoring case, else ignoring accents too, else -1.
export function findLetter(letters, used, key) {
  const lower = key.toLowerCase();
  const exact = letters.findIndex((l, i) => l.toLowerCase() === lower && !used.includes(i));
  if (exact !== -1) return exact;
  const base = foldText(key);
  return letters.findIndex((l, i) => foldText(l) === base && !used.includes(i));
}

export function sameWord(guess, target) {
  return foldText(guess) === foldText(target);
}

// The first letter stays; about 40 percent blank, at least 1.
export function pickBlanks(word, random = Math.random) {
  if (word.length <= 2) return [1];
  const indices = [];
  for (let i = 1; i < word.length; i++) indices.push(i);
  const count = Math.max(1, Math.min(Math.floor(word.length * 0.4), word.length - 1));
  return shuffle(indices, random).slice(0, count).sort((a, b) => a - b);
}

// A wrong translation is another word's English.
export function buildSpeedQuestions(words, count, { wrongRatio = 0.4, random = Math.random } = {}) {
  const pool = shuffle(words, random);
  const questions = [];
  for (let i = 0; i < count && i < pool.length; i++) {
    const word = pool[i];
    let shown = word.english;
    if (random() < wrongRatio) {
      const others = pool.filter((w, j) => j !== i && w.english !== word.english);
      if (others.length > 0) shown = others[Math.floor(random() * others.length)].english;
    }
    questions.push({
      french: word.french,
      english: word.english,
      shown,
      isCorrect: shown === word.english,
      vocab: word,
    });
  }
  return questions;
}

// Two cards per word, shuffled.
export function buildPairCards(words, count, random = Math.random) {
  const cards = [];
  words.slice(0, count).forEach((v, i) => {
    cards.push({ id: `fr-${i}`, pairId: i, lang: "fr", text: v.french, vocab: v });
    cards.push({ id: `en-${i}`, pairId: i, lang: "en", text: v.english, vocab: v });
  });
  return shuffle(cards, random);
}

export function pairScore(pairs, moves) {
  return { score: pairs + Math.max(0, pairs + 4 - moves), total: pairs * 2 };
}

// Right with or without the leading article.
export function heardRight(guess, word) {
  return sameWord(guess, stripArticle(word.french)) || sameWord(guess, word.french);
}

export function listeningHint(target, hintsUsed) {
  if (hintsUsed <= 0) return null;
  const length = target.length;
  if (length === 0) return { pattern: "", length: 0 };
  if (hintsUsed === 1 || length < 2) {
    return { pattern: target[0] + "_".repeat(length - 1), length };
  }
  return { pattern: target[0] + "_".repeat(length - 2) + target[length - 1], length };
}

export function formatClock(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
