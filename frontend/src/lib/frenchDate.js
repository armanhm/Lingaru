// The date a teacher writes in the margin: always French ("dim. 29 nov.",
// short "29 nov."), whatever the interface language. It is the notebook's
// own vocabulary, not a translation.
const LONG = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short" });
const SHORT = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });

// "2026-11-29" is that day where the learner is, not midnight UTC.
function toDate(value) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map(Number);
    return new Date(y, m - 1, d);
  }
  return new Date(value);
}

export function marginDate(date, { short = false } = {}) {
  return (short ? SHORT : LONG).format(toDate(date));
}

// The masthead's date: "lundi 30 novembre 2026".
const FULL = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

export function fullDate(date) {
  return FULL.format(toDate(date));
}
