import test from "node:test";
import assert from "node:assert/strict";
import { HISTORIES } from "../kit/fixtures/histories.js";
import { compassLayout } from "./compassLayout.js";

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`);

test("five skills around the compass, listening on top, each as far out as its value", () => {
  const { spokes } = compassLayout(HISTORIES.fiveMonths.compass, { radius: 100 });
  assert.deepEqual(spokes.map((s) => s.skill), ["listening", "reading", "structures", "writing", "speaking"]);
  near(spokes[0].x, 0);
  near(spokes[0].y, -100);
  near(spokes[0].point.y, -60);
  near(Math.hypot(spokes[1].point.x, spokes[1].point.y), 80);
});

test("a shape from three known skills, through the known ones only", () => {
  const five = compassLayout(HISTORIES.fiveMonths.compass, { radius: 100 });
  assert.equal(five.shape.length, 4);
  assert.deepEqual(five.rays, []);
  assert.equal(five.spokes.find((s) => s.skill === "speaking").point, null);
});

test("fewer known skills are single rays, never a shape", () => {
  const three = compassLayout(HISTORIES.threeDays.compass, { radius: 100 });
  assert.equal(three.shape, null);
  assert.deepEqual(three.rays.map((r) => r.skill), ["structures"]);
  const none = compassLayout(HISTORIES.none.compass, { radius: 100 });
  assert.equal(none.shape, null);
  assert.deepEqual(none.rays, []);
  assert.equal(none.spokes.length, 5);
});

test("a value of nothing right still has its point, at the centre", () => {
  const skills = HISTORIES.fiveMonths.compass.map((s) => ({ ...s, value: 0 }));
  const { shape, spokes } = compassLayout(skills, { radius: 100 });
  assert.equal(shape.length, 5);
  near(spokes[2].point.x, 0);
});
