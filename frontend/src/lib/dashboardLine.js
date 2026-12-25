import { daysBetween } from "./dayText.js";

/*
 * The one line under the greeting: the most useful fact of the day, by simple
 * rules, the first that holds. The last three days before an exam only
 * encourage: nothing is "below the target" then.
 */
const LAST_DAYS = 3;
const BREAK_DAYS = 7;
const RUN_FROM = 2;

/** Days left until the exam of a path's goal, or null without one to come. */
export function daysToExam(path) {
  const goal = path?.goal;
  if (!goal?.date || goal.date_passed) return null;
  const left = daysBetween(path.today, goal.date);
  return left >= 0 ? left : null;
}

export const isExamClose = (left) => left !== null && left <= LAST_DAYS;

// Whole days since the last practice, or null when the days are unknown.
function daysAway(days) {
  if (!days) return null;
  const last = days.counts.findLastIndex((count) => count > 0);
  return days.counts.length - 1 - last;
}

/** `home` as GET /core/home/ gives it, null while it loads: then there is no line. */
export function dashboardLine(t, home, { finished = false } = {}) {
  if (!home) return "";
  const { path, days } = home;
  const left = daysToExam(path);

  if (isExamClose(left)) {
    if (left === 0) return t("today.dash.line.examToday");
    if (left === 1) return t("today.dash.line.examTomorrow");
    return t("today.dash.line.examSoon", { count: left });
  }
  if (finished) return t("today.line.done");
  if (!path) return t(home.failed?.includes("path") ? "today.dash.line.day" : "today.dash.line.first");
  const away = daysAway(days);
  if (away !== null && away > BREAK_DAYS) return t("today.dash.line.back");
  if (left !== null) {
    const behind = home.readiness?.sections?.find((s) => s.status === "below_target")?.skill;
    return behind
      ? t("today.dash.line.examSkill", { count: left, skill: t(`today.dash.skillInLine.${behind}`) })
      : t("today.dash.line.exam", { count: left });
  }
  if (days && days.current >= RUN_FROM) {
    return away === 0
      ? t("today.dash.line.run", { count: days.current })
      : t("today.dash.line.runToday", { count: days.current, next: days.current + 1 });
  }
  return t("today.dash.line.day");
}
