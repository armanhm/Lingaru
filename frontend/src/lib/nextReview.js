/*
 * The "nothing due" line: "Nothing due. Next review tomorrow". `nextDueAt` is
 * the server's ISO time (or null); the day is counted in the learner's own
 * calendar: later today, tomorrow, a weekday within six days, else a date, in
 * the interface language.
 */
const DAY = 24 * 60 * 60 * 1000;

function calendarDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** How far off a day is, in words: "tomorrow", "on Monday", "on 3 January". */
export function whenText(t, language, due, now = new Date()) {
  // Rounded, so a daylight saving change does not shift the count.
  const days = Math.round((calendarDay(due) - calendarDay(now)) / DAY);
  if (days <= 0) return t("review.when.later");
  if (days === 1) return t("review.when.tomorrow");
  if (days <= 6) {
    const weekday = new Intl.DateTimeFormat(language, { weekday: "long" }).format(due);
    return t("review.when.weekday", { weekday });
  }
  const date = new Intl.DateTimeFormat(language, { day: "numeric", month: "long" }).format(due);
  return t("review.when.date", { date });
}

export function nothingDueText(t, language, nextDueAt, now = new Date()) {
  const due = nextDueAt ? new Date(nextDueAt) : null;
  if (!due || Number.isNaN(due.getTime())) return t("review.nothingDueNoNext");
  return t("review.nothingDue", { when: whenText(t, language, due, now) });
}
