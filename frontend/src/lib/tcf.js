// The TCF target: NCLC 4 to 10, each reading as a CEFR band.
export const NCLC_TARGETS = [4, 5, 6, 7, 8, 9, 10];

export function targetBand(nclc) {
  if (nclc == null) return null;
  if (nclc >= 9) return "C1";
  if (nclc >= 7) return "B2";
  if (nclc >= 5) return "B1";
  if (nclc >= 4) return "A2";
  return null;
}

// A learner of French who has set a TCF target.
export function isTcfLearner(user) {
  return (user?.target_language || "fr") === "fr" && user?.tcf_target_nclc != null;
}

const RANGED_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];

// The locale key of a band's NCLC range ("about NCLC 7 to 8"), or null.
export function nclcRangeKey(level) {
  return RANGED_LEVELS.includes(level) ? `report.range.${level}` : null;
}
