import test from "node:test";
import assert from "node:assert/strict";
import { NCLC_TARGETS, targetBand, isTcfLearner, nclcRangeKey, daysUntil } from "./tcf.js";

test("maps NCLC to a band", () => {
  assert.deepEqual(NCLC_TARGETS.map(targetBand), ["A2", "B1", "B1", "B2", "B2", "C1", "C1"]);
  assert.equal(targetBand(null), null);
});

test("knows a TCF learner", () => {
  assert.equal(isTcfLearner({ target_language: "fr", tcf_target_nclc: 7 }), true);
  assert.equal(isTcfLearner({ target_language: "fr", tcf_target_nclc: null }), false);
  assert.equal(isTcfLearner({ target_language: "en", tcf_target_nclc: 7 }), false);
  assert.equal(isTcfLearner(null), false);
});

test("names the NCLC range of a band", () => {
  assert.deepEqual(
    ["A1", "A2", "B1", "B2", "C1", "C2"].map(nclcRangeKey),
    ["report.range.A1", "report.range.A2", "report.range.B1", "report.range.B2", "report.range.C1", "report.range.C2"],
  );
  assert.equal(nclcRangeKey(null), null);
  assert.equal(nclcRangeKey("Z9"), null);
});

test("counts whole local days to a date", () => {
  const now = new Date(2026, 11, 13, 23, 30);
  assert.equal(daysUntil("2027-01-29", now), 47);
  assert.equal(daysUntil("2026-12-13", now), 0);
  assert.equal(daysUntil("2026-12-12", now), -1);
  assert.equal(daysUntil(null, now), null);
  assert.equal(daysUntil("soon", now), null);
});
