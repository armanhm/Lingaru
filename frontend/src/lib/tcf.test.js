import { describe, it, expect } from "vitest";
import { NCLC_TARGETS, targetBand, isTcfLearner } from "./tcf";

describe("tcf", () => {
  it("maps NCLC to a band", () => {
    expect(NCLC_TARGETS.map(targetBand)).toEqual(["A2", "B1", "B1", "B2", "B2", "C1", "C1"]);
    expect(targetBand(null)).toBeNull();
  });
  it("knows a TCF learner", () => {
    expect(isTcfLearner({ target_language: "fr", tcf_target_nclc: 7 })).toBe(true);
    expect(isTcfLearner({ target_language: "fr", tcf_target_nclc: null })).toBe(false);
    expect(isTcfLearner({ target_language: "en", tcf_target_nclc: 7 })).toBe(false);
    expect(isTcfLearner(null)).toBe(false);
  });
});
