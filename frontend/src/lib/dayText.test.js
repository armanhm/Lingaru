import test from "node:test";
import assert from "node:assert/strict";
import { addDays, dayMonth, daysBetween, fullDay, weekdayInitials } from "./dayText.js";

test("a day and its month, as each language writes them", () => {
  assert.equal(dayMonth("en", "2027-03-14"), "14 March");
  assert.equal(dayMonth("fr", "2027-03-14"), "14 mars");
  assert.equal(dayMonth("fr", "2026-12-01"), "1er décembre");
  assert.equal(dayMonth("en", "2026-11-02", { short: true }), "2 Nov");
});

test("the year only when the day is far from today", () => {
  assert.equal(dayMonth("en", "2027-03-14", { today: "2026-12-24" }), "14 March");
  assert.equal(dayMonth("en", "2025-12-29", { today: "2026-12-24" }), "29 December 2025");
  assert.equal(dayMonth("fr", "2028-06-01", { today: "2026-12-24" }), "1er juin 2028");
});

test("a whole day by its name", () => {
  assert.equal(fullDay("en", "2026-12-22"), "Tuesday 22 December");
  assert.equal(fullDay("fr", "2026-12-01"), "mardi 1er décembre");
  assert.deepEqual(weekdayInitials("en"), ["M", "T", "W", "T", "F", "S", "S"]);
});

test("days between two dates, over a change of the clock", () => {
  assert.equal(daysBetween("2026-12-24", "2027-03-14"), 80);
  assert.equal(daysBetween("2026-03-28", "2026-03-30"), 2);
  assert.equal(daysBetween("2026-12-24", "2026-12-10"), -14);
  assert.equal(addDays("2026-12-24", 8), "2027-01-01");
});
