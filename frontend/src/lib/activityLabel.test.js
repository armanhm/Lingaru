import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { activityLabel } from "./activityLabel.js";

const load = (lang) =>
  JSON.parse(readFileSync(new URL(`../locales/${lang}.json`, import.meta.url), "utf8")).gamification.activities;
const en = load("en");
const fr = load("fr");

// Every activity type the backend can write (XPActivity in backend/apps/gamification/constants.py):
// fixed types, plus mini_game_<game>, exam_<section>_<mode>, grammar_<mode>.
const GAMES = ["word_scramble", "match_pairs", "gender_snap", "speed_round", "missing_letter", "listening_challenge"];
const WRITTEN = [
  "ai_conversation", "discover_interact", "srs_review", "lesson_complete", "conjugation_drill",
  "quiz_correct", "quiz_perfect", "pronunciation", "dictation",
  ...GAMES.map((g) => `mini_game_${g}`),
  ...["CO", "CE", "EE", "EO"].flatMap((s) => ["practice", "mock"].map((m) => `exam_${s}_${m}`)),
  "grammar_drill", "grammar_diagnostic",
];

for (const [lang, labels] of [["en", en], ["fr", fr]]) {
  test(`${lang}: every activity type the backend writes has a translated label`, () => {
    for (const type of WRITTEN) {
      assert.notEqual(activityLabel(type, labels, "SERVER"), "SERVER", type);
    }
  });
}

test("an exact key wins", () => {
  assert.equal(activityLabel("quiz_perfect", en, "x"), "Quiz, perfect score");
  assert.equal(activityLabel("grammar_diagnostic", fr, "x"), "Diagnostic de grammaire");
});

test("a mini game is named when it has a translation, else the general label", () => {
  assert.equal(activityLabel("mini_game_word_scramble", en, "x"), "Mini game: word scramble");
  assert.equal(activityLabel("mini_game_word_scramble", fr, "x"), "Mini-jeu : mots mélangés");
  assert.equal(activityLabel("mini_game_memory", en, "Mini Game Memory"), "Mini game");
  assert.equal(activityLabel("mini_game_memory", fr, "Mini Game Memory"), "Mini-jeu");
});

test("an exam entry is named by its section, whatever the mode or the case", () => {
  assert.equal(activityLabel("exam_CO_practice", en, "x"), "Exam: listening");
  assert.equal(activityLabel("exam_EE_mock", fr, "x"), "Examen : expression écrite");
  assert.equal(activityLabel("exam_XX_mock", fr, "x"), "Entraînement à l'examen");
});

test("a grammar mode nobody translated falls back to the general grammar label", () => {
  assert.equal(activityLabel("grammar_review", en, "x"), "Grammar");
  assert.equal(activityLabel("grammar_review", fr, "x"), "Grammaire");
});

test("an unknown type keeps the server's label", () => {
  assert.equal(activityLabel("mystery_thing", en, "Mystery Thing"), "Mystery Thing");
  assert.equal(activityLabel("", fr, "Something"), "Something");
});

test("a prefix only matches a whole word (quiz does not match quizzes_x)", () => {
  assert.equal(activityLabel("dictationx", en, "S"), "S");
});
