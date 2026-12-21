// Round logic of the mini-games, pure and shared with the chat widgets.
// Every random choice takes `random` so tests can fix it.

import { foldText, lowerText, shuffle, stripArticle } from "./text.js";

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

// How a typed or built word compares with the right one: "exact" (case and
// spaces around aside), "accent" (right but for its accents: accepted, and
// shown as mostly right) or "wrong".
export function compareWord(guess, target) {
  if (lowerText(guess) === lowerText(target)) return "exact";
  if (foldText(guess) === foldText(target)) return "accent";
  return "wrong";
}

// Accepted: exact or right but for its accents.
export function sameWord(guess, target) {
  return compareWord(guess, target) !== "wrong";
}

// The closer of two comparisons ("exact" before "accent" before "wrong").
const RANK = { exact: 0, accent: 1, wrong: 2 };
export function closer(a, b) {
  return RANK[a] <= RANK[b] ? a : b;
}

// Missing letter's word: each blank's typed letter (`typed`, by place)
// against the word's own. Wrong if any is wrong, else "accent" if any
// differs only by its accent, else "exact".
export function compareBlanks(typed, target, blanks) {
  const kinds = blanks.map((b) => compareWord(typed[b] ?? "", target[b]));
  if (kinds.includes("wrong")) return "wrong";
  return kinds.includes("accent") ? "accent" : "exact";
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

// compareWord against the word with or without its leading article.
export function heardWord(guess, word) {
  return closer(compareWord(guess, stripArticle(word.french)), compareWord(guess, word.french));
}

// Right with or without the leading article, accents aside.
export function heardRight(guess, word) {
  return heardWord(guess, word) !== "wrong";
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

// The letter circles of a word game (Word scramble), sized to the row's
// `width` in px: the full 44 px with 8 px between them when the word fits,
// else smaller with 4 px between them, never below a tappable minimum (28 px
// for a word of up to 10 letters, 32 px for a longer one). A word that cannot
// fit one line at that minimum is split into balanced lines (`perLine` a line,
// 7 and 6 for 13 letters, never 12 and 1). With no width known yet (before
// layout) the word is drawn on one line at full size.
const TILE_MAX = 44;
const GAP_WIDE = 8;
const GAP_TIGHT = 4;

export function tileLayout(count, width) {
  const n = Math.max(1, count);
  const fits = (perLine, size, gap) => perLine * size + (perLine - 1) * gap <= width;
  if (!width || fits(n, TILE_MAX, GAP_WIDE)) return { perLine: n, lines: 1, size: TILE_MAX, gap: GAP_WIDE };
  const min = n <= 10 ? 28 : 32;
  const most = Math.max(1, Math.floor((width + GAP_TIGHT) / (min + GAP_TIGHT)));
  const lines = Math.ceil(n / most);
  const perLine = Math.ceil(n / lines);
  if (fits(perLine, TILE_MAX, GAP_WIDE)) return { perLine, lines, size: TILE_MAX, gap: GAP_WIDE };
  const room = Math.floor(((width - (perLine - 1) * GAP_TIGHT) / perLine) * 10) / 10;
  return { perLine, lines, size: Math.min(TILE_MAX, room), gap: GAP_TIGHT };
}

// The mistake journal's type for each game's wrong answer; the server allows
// the same pairs (GAME_MISTAKE_TYPES in progress/services.py).
export const GAME_MISTAKE_TYPE = {
  word_scramble: "spelling",
  missing_letter: "spelling",
  listening_challenge: "spelling",
  gender_snap: "gender",
  speed_round: "meaning",
  match_pairs: "meaning",
};

// The longest text the journal takes for one answer.
const MISTAKE_TEXT_MAX = 300;

// One answer of a round (useMiniGame's result) as the journal takes it, or
// null when it was right. Mostly right (accents only) is right: the journal
// has no notion of an accent slip. The word's row id goes with it, so the
// journal and the practice that follows know the word.
//   spelling games  the meaning shown, what was written, the word
//   gender snap     the meaning, the form chosen ("la chat"), the right one
//   speed round     the French word, the meaning taken ("" when the right
//                   one was turned down), the right meaning
export function gameMistake(game, result) {
  const type = GAME_MISTAKE_TYPE[game];
  const item = result?.item;
  if (!type || !item || result.correct) return null;
  const word = item.vocab ?? item;
  const entry = { vocabulary_id: word.id ?? null };
  if (game === "speed_round") {
    return {
      ...entry,
      prompt: item.french,
      user_answer: item.isCorrect ? "" : item.shown,
      correct_answer: item.english,
      mistake_type: type,
    };
  }
  if (game === "gender_snap") {
    return { ...entry, prompt: item.english ?? "", user_answer: result.given ?? "", correct_answer: item.french, mistake_type: type };
  }
  const given = game === "listening_challenge" ? result.guess : result.given;
  return {
    ...entry,
    prompt: item.english ?? "",
    user_answer: given ?? "",
    correct_answer: item.target ?? item.french,
    mistake_type: type,
  };
}

// Match pairs' miss as a meaning mistake: a French card turned with the
// wrong English one. Two cards of one language are a slip of memory: null.
export function pairMistake(a, b) {
  const [french, english] = a.lang === "fr" ? [a, b] : [b, a];
  if (french.lang !== "fr" || english.lang !== "en") return null;
  return {
    vocabulary_id: french.vocab?.id ?? null,
    prompt: french.text,
    user_answer: english.text,
    correct_answer: french.vocab?.english ?? "",
    mistake_type: GAME_MISTAKE_TYPE.match_pairs,
  };
}

// A round's mistakes to send: each word once (its row, else its right
// answer), none without a right answer, every text clipped to what the
// journal takes, so one long guess never costs the round.
export function uniqueMistakes(list) {
  const seen = new Set();
  const out = [];
  for (const mistake of list) {
    if (!mistake || !mistake.correct_answer?.trim()) continue;
    const key = mistake.vocabulary_id != null ? `id:${mistake.vocabulary_id}` : `answer:${lowerText(mistake.correct_answer)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      ...mistake,
      prompt: (mistake.prompt ?? "").slice(0, MISTAKE_TEXT_MAX),
      user_answer: (mistake.user_answer ?? "").slice(0, MISTAKE_TEXT_MAX),
      correct_answer: mistake.correct_answer.slice(0, MISTAKE_TEXT_MAX),
    });
  }
  return out;
}
