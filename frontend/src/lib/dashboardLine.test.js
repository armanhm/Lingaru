import test from "node:test";
import assert from "node:assert/strict";
import { HISTORIES } from "../kit/fixtures/histories.js";
import { dashboardLine } from "./dashboardLine.js";

const t = (key, options = {}) => [key, ...Object.entries(options).map(([k, v]) => `${k}=${v}`)].join(" ");
const line = (home, finished = false) => dashboardLine(t, { date: "2026-12-24", readiness: null, ...home }, { finished });
const withGoal = (date, over = {}) => ({
  ...HISTORIES.fiveMonths,
  path: { ...HISTORIES.fiveMonths.path, goal: { ...HISTORIES.fiveMonths.path.goal, date, ...over } },
});
const behind = {
  kind: "tcf",
  sections: [
    { skill: "reading", status: "at_target" },
    { skill: "writing", status: "below_target" },
    { skill: "speaking", status: "below_target" },
  ],
};

test("the last three days before an exam only encourage, whatever is behind", () => {
  assert.equal(line({ ...withGoal("2026-12-24"), readiness: behind }), "today.dash.line.examToday");
  assert.equal(line({ ...withGoal("2026-12-25"), readiness: behind }), "today.dash.line.examTomorrow");
  assert.equal(line({ ...withGoal("2026-12-27"), readiness: behind }, true), "today.dash.line.examSoon count=3");
});

test("an exam further away: the days left, with the skill below the target", () => {
  assert.equal(
    line({ ...withGoal("2026-12-28"), readiness: behind }),
    "today.dash.line.examSkill count=4 skill=today.dash.skillInLine.writing",
  );
  assert.equal(line(withGoal("2027-03-14")), "today.dash.line.exam count=80");
});

test("an exam that has passed is not counted", () => {
  assert.equal(line(withGoal("2026-12-10", { date_passed: true })), "today.dash.line.run count=9");
});

test("no practice yet: the path starts with the first session", () => {
  assert.equal(line(HISTORIES.none), "today.dash.line.first");
  // A path that could not be loaded is not a new learner.
  assert.equal(line({ ...HISTORIES.none, failed: ["path", "days"] }), "today.dash.line.day");
});

test("days in a row, and what today would make of them", () => {
  assert.equal(line(HISTORIES.threeDays), "today.dash.line.run count=3");
  const open = { ...HISTORIES.threeDays, days: { ...HISTORIES.threeDays.days, counts: [0, 6, 4, 0], current: 2 } };
  assert.equal(line(open), "today.dash.line.runToday count=2 next=3");
});

test("back after a break: a welcome, never a zero", () => {
  const counts = HISTORIES.quietYear.days.counts.map((_, i) => (i === 50 ? 4 : 0));
  const away = { ...HISTORIES.quietYear, days: { ...HISTORIES.quietYear.days, counts, current: 0 } };
  assert.equal(line(away), "today.dash.line.back");
  // Nothing in the whole twelve weeks is a break too.
  assert.equal(line({ ...away, days: { ...away.days, counts: counts.map(() => 0) } }), "today.dash.line.back");
});

test("the session done, or nothing special: a plain line", () => {
  assert.equal(line(HISTORIES.threeDays, true), "today.line.done");
  assert.equal(line(HISTORIES.quietYear), "today.dash.line.day");
  assert.equal(dashboardLine(t, null, {}), "");
});
