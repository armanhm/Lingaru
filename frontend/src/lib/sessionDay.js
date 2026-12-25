/*
 * The session day on the learner's clock, as "2026-12-24": a day of Lingaru
 * runs from 03:00 to 02:59, so 01:30 still belongs to the day before. `zone`
 * is the learner's own (user.timezone), as on the server; a zone that does
 * not exist counts as Paris, there and here. Without one, this device's clock.
 * The server decides which session is today's; this only tells an open page
 * that the day has turned.
 */
const DAY_STARTS_AT = 3;
const FALLBACK_ZONE = "Europe/Paris";

const PARTS = { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", hourCycle: "h23" };

function clockIn(zone) {
  try {
    return new Intl.DateTimeFormat("en-US", { ...PARTS, timeZone: zone });
  } catch {
    return new Intl.DateTimeFormat("en-US", { ...PARTS, timeZone: FALLBACK_ZONE });
  }
}

export function sessionDay(now = Date.now(), zone = undefined) {
  const parts = Object.fromEntries(clockIn(zone || undefined).formatToParts(new Date(now)).map((p) => [p.type, Number(p.value)]));
  const day = parts.day - (parts.hour < DAY_STARTS_AT ? 1 : 0);
  return new Date(Date.UTC(parts.year, parts.month - 1, day)).toISOString().slice(0, 10);
}
