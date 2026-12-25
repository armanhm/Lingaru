/*
 * The session day on this device's clock, as "2026-12-24": a day of Lingaru
 * runs from 03:00 to 02:59, so 01:30 still belongs to the day before. The
 * server decides which session is today's; this only tells an open page that
 * the day has turned.
 */
const DAY_STARTS_AT = 3;

export function sessionDay(now = Date.now()) {
  const d = new Date(now);
  if (d.getHours() < DAY_STARTS_AT) d.setDate(d.getDate() - 1);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
