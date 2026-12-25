import test from "node:test";
import assert from "node:assert/strict";
import { minutesLeft, sessionHolds, sessionPoints, sessionProgress, sessionReasonLine } from "./todaySummary.js";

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

const open = (over = {}) => ({
  article: { id: 1 },
  items: Array.from({ length: 8 }, (_, i) => ({ id: `q${i}` })),
  practice: [{ id: "w1", kind: "write", answer: null }, { id: "s1", kind: "speak", answer: null }],
  ...over,
});
const answeredItems = (n) => open().items.map((it, i) => (i < n ? { ...it, answer: { correct: true } } : it));

test("the minutes left count what is still open", () => {
  assert.equal(minutesLeft(open()), 2 + 8 + 5 + 1);
  assert.equal(minutesLeft(open({ items: answeredItems(5) })), 3 + 5 + 1);
  assert.equal(minutesLeft(open({ items: answeredItems(8), practice: [] })), 0);
  assert.equal(minutesLeft(open({ article: null, weather: { city: "Paris" }, practice: [] })), 1 + 8);
});

test("a session in a few words: what it holds, and only that", () => {
  const t = (key, { count } = {}) => ({ questions: `${count} questions`, text: "a short text", aloud: "a minute aloud" })[key.split(".").at(-1)];
  assert.equal(sessionHolds(t, "en", open()), "8 questions, a short text and a minute aloud");
  assert.equal(sessionHolds(t, "fr", open()), "8 questions, a short text et a minute aloud");
  assert.equal(sessionHolds(t, "en", open({ practice: [open().practice[0]] })), "8 questions and a short text");
  assert.equal(sessionHolds(t, "en", open({ practice: [] })), "8 questions");
});

test("what a session is built around: two points at most, in the language of the app", () => {
  const targets = [
    { key: "a", kind: "word", label_fr: "emprunter", label_en: "to borrow" },
    { key: "b", kind: "grammar", label_fr: "passer avec être", label_en: "passer with être" },
    { key: "c", kind: "trap", label_fr: "actuellement", label_en: null },
    { key: "d", kind: "grammar", label_fr: "le subjonctif", label_en: "the subjunctive" },
  ];
  assert.deepEqual(sessionPoints(targets), ["passer avec être", "actuellement"]);
  assert.deepEqual(sessionPoints(targets.slice(0, 1)), ["emprunter"]);
  assert.deepEqual(sessionPoints(undefined), []);
  // The short name, as on the session page, never the sentence of its English label.
  assert.deepEqual(sessionPoints([{ key: "e", kind: "trap", label_fr: "magasin", label_en: "un magasin is a shop" }]), ["magasin"]);
});
