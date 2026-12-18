import test from "node:test";
import assert from "node:assert/strict";
import { formatRelative } from "./relativeTime.js";

// A fixed "now" at midday UTC, so the short date is the same day anywhere
// within eleven hours of UTC.
const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);
const ago = (seconds) => new Date(NOW - seconds * 1000).toISOString();

test("under a minute is now, in the learner's language", () => {
  assert.equal(formatRelative(ago(30), "en", NOW), "now");
  assert.equal(formatRelative(ago(30), "fr", NOW), "maintenant");
});

test("minutes, hours and days count back", () => {
  assert.equal(formatRelative(ago(5 * 60), "en", NOW), "5 minutes ago");
  assert.equal(formatRelative(ago(3 * 3600), "en", NOW), "3 hours ago");
  assert.equal(formatRelative(ago(2 * 86400), "en", NOW), "2 days ago");
});

test("older than a week is a short date", () => {
  assert.equal(formatRelative(ago(30 * 86400), "en", NOW), "Nov 18");
  assert.equal(formatRelative(ago(30 * 86400), "fr", NOW), "18 nov.");
});

test("no date, or one that cannot be read, is an empty string", () => {
  assert.equal(formatRelative(null, "en", NOW), "");
  assert.equal(formatRelative("", "en", NOW), "");
  assert.equal(formatRelative("not a date", "en", NOW), "");
});
