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
