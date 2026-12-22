/*
 * The TCF report's overall line ("Behind on writing and speaking."), shared by
 * /report and Today's readiness widget so the two always say the same thing.
 * `overall` is build_report's { status, sections }.
 */

export const OVERALL_TONE = { behind: "text-warn", not_enough: "text-fg-3", on_track: "text-ok" };
export const OVERALL_KEY = { behind: "behind", not_enough: "notEnough", on_track: "onTrack" };

export function overallLine(t, lang, overall) {
  const sections = new Intl.ListFormat(lang, { style: "long", type: "conjunction" }).format(
    (overall?.sections || []).map((s) => t(`report.sectionInLine.${s}`)),
  );
  return t(`report.overall.${OVERALL_KEY[overall?.status] || "onTrack"}`, { sections });
}
