// The Practice 2 project's fixtures, for its frames in places/practice2.js.
// Made up, the fields the API sends. Later tasks add their answers here.
import { WORDS } from "./learning";
import examSession from "./examSession.json";

// 24 made-up words for the mini-games. 14 have a gender (the others are verbs,
// adjectives and adverbs). The first has 13 letters without its article, so the
// Word scramble frame shows a long word's tiles; word 4 has a long English
// meaning, so the Match pairs frame (6 pairs) shows a long card.
const word = (french, english, part_of_speech, gender) => ({
  french,
  english,
  part_of_speech,
  ...(gender ? { gender } : {}),
});
const GAME_WORDS = [
  word("le réfrigérateur", "fridge", "noun", "m"),
  word("la boulangerie", "bakery", "noun", "f"),
  word("emprunter", "to borrow", "verb"),
  word("le kiosque", "the little shop on the corner that sells newspapers", "noun", "m"),
  word("la fenêtre", "window", "noun", "f"),
  word("doucement", "gently", "adverb"),
  word("le pont", "bridge", "noun", "m"),
  word("la rivière", "river", "noun", "f"),
  word("traverser", "to cross", "verb"),
  word("le parapluie", "umbrella", "noun", "m"),
  word("la gare", "station", "noun", "f"),
  word("lointain", "distant", "adjective"),
  word("le marché", "market", "noun", "m"),
  word("la tarte", "tart", "noun", "f"),
  word("attendre", "to wait", "verb"),
  word("le salon", "living room", "noun", "m"),
  word("la cuisine", "kitchen", "noun", "f"),
  word("brillant", "bright", "adjective"),
  word("le voisin", "neighbour", "noun", "m"),
  word("la place", "square", "noun", "f"),
  word("ouvrir", "to open", "verb"),
  word("le jardin", "garden", "noun", "m"),
  word("la bibliothèque", "library", "noun", "f"),
  word("souvent", "often", "adverb"),
];

// With no count (or 1) the answer is the one word Today shows; with a count,
// the first `count` words (only the gendered ones with `gendered`).
function randomWords({ learner, params }) {
  const count = Number(params?.count);
  if (!count || count === 1) return WORDS[learner];
  const pool = params?.gendered ? GAME_WORDS.filter((w) => w.gender) : GAME_WORDS;
  return pool.slice(0, count);
}

// Exam prep: the four sections, Reading at an estimated B1 after two
// sessions, Listening at A2, Writing and Speaking not started.
const examSection = (code, label, exercise_count, sessions_completed, estimated_cefr, best_score_pct) => ({
  code,
  label,
  exercise_count,
  sessions_completed,
  best_score_pct,
  estimated_cefr,
});
const EXAM_HUB = {
  sections: [
    examSection("CO", "Compréhension orale", 4, 1, "A2", 55),
    examSection("CE", "Compréhension écrite", 6, 2, "B1", 72),
    examSection("EE", "Expression écrite", 3, 0, "", 0),
    examSection("EO", "Expression orale", 3, 0, "", 0),
  ],
};

// Three made-up reading exercises at the level asked for; the third has a
// long title, so a row shows how it wraps.
function examExercises({ params }) {
  const level = params?.level || "A1";
  const exercise = (id, title, question_count, time_limit_seconds) => ({
    id,
    title,
    section: params?.section || "CE",
    cefr_level: level,
    time_limit_seconds,
    question_count,
  });
  return [
    exercise(301, "Le samedi de Lucie", 3, 300),
    exercise(302, "Un avis du quartier", 1, 120),
    exercise(303, "La fête du quartier aura lieu dans le jardin de la bibliothèque municipale", 4, 480),
  ];
}

export const practice2Routes = [
  { method: "get", path: "/content/vocabulary/random/", reply: randomWords },
  { method: "post", path: "/gamification/mini-game/score/", reply: () => ({ xp_earned: 12 }) },
  { method: "get", path: "/exam-prep/hub/", reply: () => EXAM_HUB },
  { method: "get", path: "/exam-prep/exercises/", reply: examExercises },
  { method: "post", path: "/exam-prep/sessions/start/", reply: () => examSession },
];
