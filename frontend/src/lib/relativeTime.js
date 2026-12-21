// When something last changed, in the learner's language: "now", "5 minutes
// ago", "yesterday" up to a week back (Intl.RelativeTimeFormat, numeric
// "auto"), then a short date ("18 nov."). No date, or one that cannot be
// read, is "". `now` is there for tests.
const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

export function formatRelative(iso, lang, now = Date.now()) {
  if (!iso) return "";
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return "";
  const seconds = (now - then.getTime()) / 1000;
  if (seconds >= WEEK) return then.toLocaleDateString(lang, { day: "numeric", month: "short" });
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  // A date a little ahead of this clock reads as now too.
  if (seconds < MINUTE) return rtf.format(0, "second");
  if (seconds < HOUR) return rtf.format(-Math.floor(seconds / MINUTE), "minute");
  if (seconds < DAY) return rtf.format(-Math.floor(seconds / HOUR), "hour");
  return rtf.format(-Math.floor(seconds / DAY), "day");
}
