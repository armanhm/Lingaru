import test from "node:test";
import assert from "node:assert/strict";
import { marginDate } from "./frenchDate.js";

test("the margin date is the short French weekday, day and month", () => {
  assert.equal(marginDate(new Date(2026, 10, 29)), "dim. 29 nov.");
  assert.equal(marginDate(new Date(2026, 7, 1)), "sam. 1 août");
});

test("the short form drops the weekday", () => {
  assert.equal(marginDate(new Date(2026, 10, 29), { short: true }), "29 nov.");
});

test("a date-only string is read as that day, wherever the learner is", () => {
  assert.equal(marginDate("2026-11-29"), "dim. 29 nov.");
});

test("it accepts an ISO timestamp", () => {
  assert.equal(marginDate(new Date(2026, 10, 29, 12).toISOString(), { short: true }), "29 nov.");
});
