/*
 * Four learners of the first page, as GET /core/home/ describes them: the real
 * answers of the backend's own test histories (backend/apps/core/tests/
 * dashboard_histories.py), seen on Thursday 24 December 2026.
 */
export const HISTORY_DAY = "2026-12-24";

export const HISTORIES = {
  none: {
    path: null,
    compass: [
      { skill: "listening", value: null, answers: 0, needed: 10 },
      { skill: "reading", value: null, answers: 0, needed: 10 },
      { skill: "writing", value: null, answers: 0, needed: 3 },
      { skill: "speaking", value: null, answers: 0, needed: 3 },
      { skill: "structures", value: null, answers: 0, needed: 10 },
    ],
    days: null,
    failed: [],
  },
  threeDays: {
    path: {
      start: { date: "2026-12-22", level: null },
      today: "2026-12-24",
      goal: { level: "B2", nclc: null, source: "target_level", date: null, date_passed: false, reached: false },
      unit: "day",
      active: ["2026-12-22", "2026-12-23", "2026-12-24"],
      moments: [],
      status: [],
    },
    compass: [
      { skill: "listening", value: null, answers: 0, needed: 10 },
      { skill: "reading", value: null, answers: 4, needed: 10 },
      { skill: "writing", value: null, answers: 1, needed: 3 },
      { skill: "speaking", value: null, answers: 0, needed: 3 },
      { skill: "structures", value: 0.64, answers: 14, needed: 10 },
    ],
    days: { from: "2026-12-21", to: "2026-12-24", first: "2026-12-22", counts: [0, 6, 4, 8], current: 3, best: 3 },
    failed: [],
  },
  fiveMonths: {
    path: {
      start: { date: "2026-07-21", level: "A2" },
      today: "2026-12-24",
      goal: { level: "B2", nclc: 7, source: "tcf", date: "2027-03-14", date_passed: false, reached: false },
      unit: "week",
      active: [
        "2026-07-20", "2026-07-27", "2026-08-03", "2026-08-24", "2026-08-31", "2026-09-07", "2026-09-14",
        "2026-09-21", "2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02",
        "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21",
      ],
      moments: [
        { kind: "level", date: "2026-11-02", skill: "reading", level: "B1" },
        { kind: "first_full_writing", date: "2026-10-09" },
        { kind: "best_run", date: "2026-12-01", days: 14 },
      ],
      status: [
        { skill: "listening", level: "B1", confirmed: false },
        { skill: "reading", level: "B2", confirmed: false },
      ],
    },
    compass: [
      { skill: "listening", value: 0.6, answers: 40, needed: 10 },
      { skill: "reading", value: 0.8, answers: 20, needed: 10 },
      { skill: "writing", value: 0.6, answers: 8, needed: 3 },
      { skill: "speaking", value: null, answers: 2, needed: 3 },
      { skill: "structures", value: 0.7, answers: 100, needed: 10 },
    ],
    days: {
      from: "2026-10-05",
      to: "2026-12-24",
      first: "2026-07-21",
      counts: [
        3, 4, 0, 6, 8, 0, 0, 5, 6, 0, 3, 4, 0, 0, 7, 4, 0, 5, 6, 0, 0, 4, 5, 0, 7, 3, 0, 0, 6, 6, 0, 3, 4,
        0, 0, 7, 3, 0, 5, 6, 0, 0, 4, 0, 6, 7, 3, 4, 5, 6, 7, 3, 4, 5, 6, 7, 4, 4, 0, 6, 0, 0, 0, 5, 0, 0,
        3, 0, 0, 0, 7, 0, 19, 6, 22, 7, 18, 5, 20, 6, 7,
      ],
      current: 9,
      best: 14,
    },
    failed: [],
  },
  quietYear: {
    path: {
      start: { date: "2025-12-29", level: "B1" },
      today: "2026-12-24",
      goal: { level: "C1", nclc: null, source: "target_level", date: null, date_passed: false, reached: false },
      unit: "week",
      active: ["2025-12-29", "2026-03-09", "2026-08-31", "2026-12-21"],
      moments: [],
      status: [],
    },
    compass: [
      { skill: "listening", value: null, answers: 0, needed: 10 },
      { skill: "reading", value: null, answers: 0, needed: 10 },
      { skill: "writing", value: null, answers: 0, needed: 3 },
      { skill: "speaking", value: null, answers: 0, needed: 3 },
      { skill: "structures", value: 0.6, answers: 10, needed: 10 },
    ],
    days: {
      from: "2026-10-05",
      to: "2026-12-24",
      first: "2025-12-29",
      counts: [
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 5, 0, 0,
      ],
      current: 0,
      best: 5,
    },
    failed: [],
  },
};

const DAY_MS = 86_400_000;
const shift = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** Every date of a history moved by whole weeks, so its Mondays stay Mondays. */
export function movedBy(weeks, value) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return shift(value, 7 * weeks);
  if (Array.isArray(value)) return value.map((v) => movedBy(weeks, v));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, movedBy(weeks, v)]));
  }
  return value;
}

/** A history with its exam on another day. */
export function withExam(history, date, over = {}) {
  return { ...history, path: { ...history.path, goal: { ...history.path.goal, date, ...over } } };
}
