import assert from "node:assert/strict";
import { test } from "node:test";
import { coverFrame, stillFrames } from "./stills.mjs";

test("one still per scene at its last frame, two for a question", () => {
  const scenes = [
    { index: 0, type: "hook", from: 0, frames: 100 },
    { index: 1, type: "question", from: 100, frames: 200, answerFrom: 120 },
  ];
  assert.deepEqual(stillFrames({ scenes }), [
    { name: "01-hook", frame: 99 },
    { name: "02-question", frame: 219 },
    { name: "02-question-answer", frame: 299 },
  ]);
});

test("the cover is the hook with everything in place", () => {
  assert.equal(coverFrame({ scenes: [{ from: 0, frames: 120 }, { from: 120, frames: 60 }] }), 119);
});
