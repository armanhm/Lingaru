import test from "node:test";
import assert from "node:assert/strict";
import { forgetLearner } from "./forgetLearner.js";

function storageWith(keys) {
  const kept = new Map(keys.map((key) => [key, "x"]));
  return {
    get length() { return kept.size; },
    key: (i) => [...kept.keys()][i] ?? null,
    removeItem: (key) => kept.delete(key),
    keys: () => [...kept.keys()],
  };
}

test("everything of this learner goes, the device's look and another learner's answers stay", () => {
  const storage = storageWith([
    "lingaru:flashcard-answers:7", "lingaru:flashcard-answers:71", "word-of-day:ada:fr", "word-of-day:adam:fr",
    "sky-body", "lingaru-tz-detected", "lingaru-played:dashboard", "theme", "lingaru-ui-language",
  ]);
  forgetLearner({ id: 7, username: "ada" }, storage);
  assert.deepEqual(storage.keys(), ["lingaru:flashcard-answers:71", "word-of-day:adam:fr", "theme", "lingaru-ui-language"]);
});

test("a browser without storage is no reason to fail", () => {
  const broken = { get length() { throw new Error("denied"); } };
  assert.doesNotThrow(() => forgetLearner({ id: 7, username: "ada" }, broken));
});
