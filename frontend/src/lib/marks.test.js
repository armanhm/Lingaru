import test from "node:test";
import assert from "node:assert/strict";
import { markWord, badgeKey } from "./marks.js";

const CASES = [
  ["quizzes_completed", 1, "Vu"],
  ["quizzes_completed", 50, "50"],
  ["perfect_quizzes", 1, "20/20"],
  ["streak_days", 7, "7 j."],
  ["streak_days", 30, "30 j."],
  ["total_xp", 1000, "B"],
  ["total_xp", 10000, "TB"],
  ["ai_conversations", 10, "Oral"],
  ["level", 500, "A"],
  ["level", 10000, "E"],
];

for (const [criteria_type, criteria_value, word] of CASES) {
  test(`${criteria_type} ${criteria_value} is written "${word}"`, () => {
    assert.equal(markWord({ criteria_type, criteria_value }), word);
  });
}

test("any other rule is written Vu", () => {
  assert.equal(markWord({ criteria_type: "streak_days", criteria_value: 100 }), "Vu");
  assert.equal(markWord({ criteria_type: "mystery", criteria_value: 1 }), "Vu");
  assert.equal(markWord({}), "Vu");
});

test("badgeKey is the rule's type and value", () => {
  assert.equal(badgeKey({ criteria_type: "streak_days", criteria_value: 7 }), "streak_days_7");
});
