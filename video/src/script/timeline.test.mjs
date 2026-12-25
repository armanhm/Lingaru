import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { assumedSeconds, buildTimeline, isNearLimit, momentOf, spokenLines } from "./timeline.mjs";

const pilot = JSON.parse(readFileSync(new URL("../../scripts/passe-compose-imparfait.json", import.meta.url), "utf8"));
const voiceFor = (script, seconds) => ({
  lines: spokenLines(script).map((text, i) => ({ text, file: `${i}.wav`, seconds })),
});
const small = {
  slug: "small",
  scenes: [
    { type: "example", lines: ["Il pleuvait.", "Je lisais."] },
    { type: "question", lines: ["Et toi ?"], think: 3, answerLines: ["Oui."] },
    { type: "outro", lines: ["Au revoir."] },
  ],
};

test("a line lasts as long as its recording, with a pause after it and after the scene", () => {
  const { fps, scenes } = buildTimeline(small, voiceFor(small, 2));
  assert.equal(fps, 30);
  const pause = Math.round(0.35 * 30);
  assert.deepEqual(scenes[0].lines, [
    { text: "Il pleuvait.", from: 0, frames: 60, file: "0.wav" },
    { text: "Je lisais.", from: 60 + pause, frames: 60, file: "1.wav" },
  ]);
  assert.equal(scenes[0].frames, 2 * (60 + pause) + 15);
});

test("a recording is never cut: a part of a frame counts as a whole one", () => {
  const { scenes } = buildTimeline(small, voiceFor(small, 2.01));
  assert.equal(scenes[0].lines[0].frames, 61);
});

test("scenes follow each other without a gap or an overlap", () => {
  const timeline = buildTimeline(pilot, voiceFor(pilot, 2));
  let from = 0;
  for (const [i, scene] of timeline.scenes.entries()) {
    assert.equal(scene.index, i);
    assert.equal(scene.type, pilot.scenes[i].type);
    assert.equal(scene.scene, pilot.scenes[i]);
    assert.equal(scene.from, from);
    assert.ok(Number.isInteger(scene.frames));
    from += scene.frames;
  }
  assert.equal(timeline.frames, from);
  assert.equal(timeline.seconds, from / 30);
});

test("without voice a line takes the time the pilot took: slow questions, faster long lines", () => {
  const seconds = (count, end = ".") => assumedSeconds("a".repeat(count - 1) + end);
  assert.equal(seconds(97, "?"), 10);
  assert.equal(seconds(57), 5);
  assert.equal(seconds(134), 10);
  assert.equal(seconds(4), 1.2);
});

test("the assumed lengths are close to what the pilot's voice took", () => {
  const recorded = 43.7;
  const assumed = spokenLines(pilot).reduce((sum, line) => sum + assumedSeconds(line), 0);
  assert.ok(Math.abs(assumed - recorded) < 1, `${assumed} s`);
});

test("a video close to the limit is pointed out before its voice is made", () => {
  assert.equal(isNearLimit({ seconds: 57 }), false);
  assert.equal(isNearLimit({ seconds: 57.1 }), true);
});

test("without voice a line has whole frames and no file", () => {
  const long = "L'imparfait plante le décor de l'histoire.";
  const { scenes } = buildTimeline({ slug: "x", scenes: [{ type: "rule", lines: ["Oui.", long] }] }, null);
  assert.deepEqual(scenes[0].lines.map((line) => line.frames), [36, Math.ceil((long.length / 11.4) * 30)]);
  assert.equal(scenes[0].lines[0].file, null);
});

test("the answer comes after the question and the time to think", () => {
  const question = buildTimeline(small, voiceFor(small, 2)).scenes[1];
  const pause = Math.round(0.35 * 30);
  assert.equal(question.answerFrom, 60 + pause + 90);
  assert.equal(question.lines[1].from, question.answerFrom);
  assert.equal(question.frames, question.answerFrom + 60 + pause + 15);
  assert.equal("answerFrom" in buildTimeline(small, null).scenes[0], false);
});

test("a line that changed after its recording is reported, not spoken with the old words", () => {
  const voice = voiceFor(small, 2);
  voice.lines[1].text = "Je lisait.";
  assert.throws(() => buildTimeline(small, voice), /small: line 2 \("Je lisais\."\) has no recording/);
});

test("a missing, extra or unusable recording is reported", () => {
  const voice = voiceFor(small, 2);
  assert.throws(() => buildTimeline(small, { lines: voice.lines.slice(0, 4) }), /line 5 \("Au revoir\."\)/);
  assert.throws(
    () => buildTimeline(small, { lines: [...voice.lines, { text: "Encore.", file: "5.wav", seconds: 1 }] }),
    /"Encore\."\) is not in the script/,
  );
  voice.lines[0].seconds = 0;
  assert.throws(() => buildTimeline(small, voice), /line 1 .* no length/);
});

test("more than 60 seconds is an error that gives the length", () => {
  assert.throws(() => buildTimeline(pilot, voiceFor(pilot, 6)), /passe-compose-imparfait: .*\d+\.\d s.* 60/);
});

test("the pilot with assumed lengths is between 40 and 60 seconds", () => {
  const { seconds } = buildTimeline(pilot, null);
  assert.ok(seconds >= 40 && seconds <= 60, `${seconds} s`);
});

test("momentOf gives the frame when a place in the scene's words is said", () => {
  const lines = [
    { text: "Il pleuvait.", from: 0, frames: 60 },
    { text: "Je lisais.", from: 71, frames: 50 },
  ];
  assert.equal(momentOf(lines, 0), 0);
  assert.equal(momentOf(lines, 6), 30);
  // "Il pleuvait. " is 13 characters, so 13 is the start of the second line.
  assert.equal(momentOf(lines, 13), 71);
  assert.equal(momentOf(lines, 18), 96);
  assert.equal(momentOf(lines, 999), 121);
});
