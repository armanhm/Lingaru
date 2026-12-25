import test from "node:test";
import assert from "node:assert/strict";
import { sessionDay } from "./sessionDay.js";

test("a day runs from 03:00 to 02:59, across months and years", () => {
  assert.equal(sessionDay(new Date(2026, 11, 24, 3, 0)), "2026-12-24");
  assert.equal(sessionDay(new Date(2026, 11, 24, 23, 59)), "2026-12-24");
  assert.equal(sessionDay(new Date(2026, 11, 25, 2, 59)), "2026-12-24");
  assert.equal(sessionDay(new Date(2026, 11, 25, 3, 0)), "2026-12-25");
  assert.equal(sessionDay(new Date(2027, 0, 1, 0, 30)), "2026-12-31");
});

test("a day is counted on the learner's own clock, wherever the device is", () => {
  // 02:30 in Toronto on the 25th is 08:30 in Paris.
  const now = Date.UTC(2026, 11, 25, 7, 30);
  assert.equal(sessionDay(now, "America/Toronto"), "2026-12-24");
  assert.equal(sessionDay(now, "Europe/Paris"), "2026-12-25");
  assert.equal(sessionDay(Date.UTC(2026, 11, 25, 8, 0), "America/Toronto"), "2026-12-25");
  assert.equal(sessionDay(Date.UTC(2026, 11, 31, 16, 0), "Asia/Tokyo"), "2026-12-31");
  // Midnight itself, which some engines write as 24.
  assert.equal(sessionDay(Date.UTC(2026, 11, 31, 23, 0), "Europe/Paris"), "2026-12-31");
});

test("a zone that does not exist counts as Paris, as on the server", () => {
  const now = Date.UTC(2026, 11, 25, 1, 30);
  assert.equal(sessionDay(now, "Nowhere/Land"), sessionDay(now, "Europe/Paris"));
});
