/*
 * The days of the first page in words, in the language of the app: "14 March",
 * "14 mars", "1er décembre". Dates are the learner's session days, as
 * YYYY-MM-DD, and are never moved by a time zone.
 */
const DAY_MS = 86_400_000;
const utc = (iso) => new Date(`${iso}T00:00:00Z`);
const locale = (lang) => (lang?.startsWith("fr") ? "fr-FR" : "en-GB");

/** Whole days from one date to another. */
export function daysBetween(from, to) {
  return Math.round((utc(to) - utc(from)) / DAY_MS);
}

/** The date `days` after another. */
export function addDays(iso, days) {
  return new Date(utc(iso).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

function write(lang, iso, parts) {
  const text = new Intl.DateTimeFormat(locale(lang), { ...parts, timeZone: "UTC" }).format(utc(iso)).replace(",", "");
  // French counts the first of a month: "1er décembre".
  return lang?.startsWith("fr") ? text.replace(/(^|\s)1(?=\s)/, (_, space) => `${space}1er`) : text;
}

// A date this far from today is given with its year.
const FAR = 300;

export function dayMonth(lang, iso, { short = false, today } = {}) {
  const far = today && Math.abs(daysBetween(today, iso)) > FAR;
  return write(lang, iso, { day: "numeric", month: short ? "short" : "long", ...(far ? { year: "numeric" } : {}) });
}

/** "Tuesday 22 December", "mardi 22 décembre". */
export function fullDay(lang, iso) {
  return write(lang, iso, { weekday: "long", day: "numeric", month: "long" });
}

/** Monday to Sunday, by their first letter. */
export function weekdayInitials(lang) {
  const format = new Intl.DateTimeFormat(locale(lang), { weekday: "narrow", timeZone: "UTC" });
  return Array.from({ length: 7 }, (_, i) => format.format(utc(addDays("2026-12-21", i))));
}

/** A month in short: "Oct", "oct.". */
export function monthName(lang, iso) {
  return write(lang, iso, { month: "short" });
}
