import test from "node:test";
import assert from "node:assert/strict";
import { sessionProgress, sessionReasonLine } from "./todaySummary.js";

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

test("how far a session is comes from its items, whatever the server's counters say", () => {
  const right = { answer: { correct: true, helped: true } };
  const session = {
    answered: 0,
    items: [{ id: "q1", ...right }, { id: "q2", answer: { correct: false } }],
    practice: [{ id: "w1", kind: "write", answer: { status: "skipped" } }, { id: "s1", kind: "speak", answer: null }, { id: "x1", kind: "sing" }],
  };
  const { practice, ...progress } = sessionProgress(session);
  assert.deepEqual(practice.map((p) => p.id), ["w1", "s1"]);
  assert.deepEqual(progress, {
    total: 2, answered: 2, score: 1, helped: 1, done: true, writeOpen: false, speakOpen: true, started: true, finished: false,
  });
  session.practice[1].answer = { status: "pending" };
  assert.equal(sessionProgress(session).finished, true);
});

test("an empty session is neither started, done nor finished", () => {
  const { started, done, finished } = sessionProgress({ items: [] });
  assert.deepEqual([started, done, finished], [false, false, false]);
});
