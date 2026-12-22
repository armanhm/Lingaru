import test from "node:test";
import assert from "node:assert/strict";
import { sessionReasonLine } from "./todaySummary.js";

const fakeT = (key, vars = {}) => `${key}:${JSON.stringify(vars)}`;

test("prefers returning mistakes with topic when both are present", () => {
  assert.equal(
    sessionReasonLine(fakeT, {
      returningMistakes: 2,
      targets: [{ key: "a", label_fr: "le subjonctif" }],
      topicPhrase: "culture",
    }),
    'today.summary.mistakesAndTopic:{"count":2,"topic":"culture"}',
  );
});

test("uses returning mistakes alone when no named topic exists", () => {
  assert.equal(
    sessionReasonLine(fakeT, { returningMistakes: 1, targets: [], topicPhrase: "" }),
    'today.summary.mistakesOnly:{"count":1}',
  );
});

test("falls back to focus targets with or without topic when no mistakes came back", () => {
  const targets = [
    { key: "a", label_fr: "passer avec être" },
    { key: "b", label_fr: "emprunter" },
    { key: "c", label_fr: "" },
  ];
  assert.equal(
    sessionReasonLine(fakeT, { returningMistakes: 0, targets, topicPhrase: "technology" }),
    'today.summary.targetsAndTopic:{"count":2,"topic":"technology"}',
  );
  assert.equal(
    sessionReasonLine(fakeT, { returningMistakes: 0, targets, topicPhrase: "" }),
    'today.summary.targetsOnly:{"count":2}',
  );
});

test("uses topic alone or returns empty string when there is no signal", () => {
  assert.equal(
    sessionReasonLine(fakeT, { returningMistakes: 0, targets: [], topicPhrase: "science" }),
    'today.summary.topicOnly:{"topic":"science"}',
  );
  assert.equal(sessionReasonLine(fakeT, { returningMistakes: 0, targets: [], topicPhrase: "" }), "");
  assert.equal(sessionReasonLine(fakeT), "");
});
