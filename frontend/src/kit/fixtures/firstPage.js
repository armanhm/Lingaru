import { HISTORIES, HISTORY_DAY, movedBy, withExam } from "./histories";

/*
 * The first page of a learner for each history the kit shows: what differs
 * from Camille's usual fixtures in the user, in GET /core/home/ and in today's
 * session. The histories are of a Thursday; here they are moved to the last
 * Thursday, so the exam is still ahead whenever the kit is opened.
 */
const WEEK_MS = 7 * 86_400_000;
const weeks = Math.floor((Date.now() - Date.parse(`${HISTORY_DAY}T00:00:00Z`)) / WEEK_MS);
const move = (value) => movedBy(weeks, value);
const day = move(HISTORY_DAY);
const next = new Date(Date.parse(`${day}T00:00:00Z`) + WEEK_MS / 7).toISOString().slice(0, 10);

const minutes = (estimated, goal = 15) => ({ goal_minutes: goal, estimated_minutes: estimated });
const review = (due) => ({ due, next_due_at: null, has_practised: true, open_review_id: null });
// The flashcards left today (reviews, new words) and done, then the points due.
const cards = (reviews, fresh, done = 0) => ({ reviews, new: fresh, done, finished: reviews + fresh === 0 });
const rhythm = (flashcards, points) => ({ flashcards, core_review: review(points) });

const section = (skill, band, tests, status, over = {}) => ({
  skill,
  exam: { band, below: false, confirmed: false, tests, full: 0, ...over },
  daily: { band: null, answers: 0, practised: false },
  status,
});
const READINESS = {
  kind: "tcf",
  target: { nclc: 7, band: "B2", upper_of_band: false, next_band: "C1" },
  weeks_left: { weeks: 11, passed: false },
  overall: { status: "behind", sections: ["writing"] },
  sections: [
    section("listening", "B1", 1, "not_enough"),
    section("reading", "B2", 2, "not_enough"),
    section("writing", "B1", 2, "below_target", { below: true }),
    section("speaking", null, 0, "not_enough"),
  ],
};
const TRAP = {
  kind: "trap",
  point_key: "trap:ff-magasin",
  headword: "un magasin",
  meaning: "a shop, not a magazine",
  title: "un magasin is a shop",
  explanation: "Un magasin is a shop. A magazine that you read is un magazine.",
  pairs: [{ wrong: "J'ai lu un magasin.", right: "J'ai lu un magazine.", lang: "fr" }],
  reason: "new_trap",
};
const TARGETS = [
  { key: "grammar.subjonctif", label_fr: "le subjonctif", label_en: "the subjunctive", kind: "grammar" },
  { key: "grammar.en", label_fr: "le pronom « en »", label_en: "the pronoun « en »", kind: "grammar" },
];
const SPEAK = { id: "s1", kind: "speak", prompt: "Raconte ta soirée d'hier.", target: "le passé composé", answer: null };

const exam = (history) => ({
  user: { tcf_target_nclc: 7, tcf_exam_date: history.path.goal.date, target_level: "B2" },
  home: { ...history, date: day, readiness: READINESS, daily_pick: TRAP, daily_goal: minutes(6), rhythm: rhythm(cards(12, 5), 6) },
  session: { targets: TARGETS, answered: 5, practice: [SPEAK] },
});
const plain = { tcf_target_nclc: null, tcf_exam_date: null };
const months = move(HISTORIES.fiveMonths);

// One level confirmed ten days ago, close to today on the path.
const oneLevel = move({
  ...HISTORIES.fiveMonths,
  path: {
    ...HISTORIES.fiveMonths.path,
    goal: { ...HISTORIES.quietYear.path.goal, level: "B2" },
    moments: [{ kind: "level", date: "2026-12-14", skill: "reading", level: "B1" }],
  },
});
// The level given at the start is the goal, and no exam test has confirmed it.
const sameLevel = move({
  ...HISTORIES.fiveMonths,
  path: {
    ...HISTORIES.fiveMonths.path,
    start: { ...HISTORIES.fiveMonths.path.start, level: "B1" },
    goal: { ...HISTORIES.quietYear.path.goal, level: "B1" },
    moments: [],
    status: [{ skill: "listening", level: "B1", confirmed: false }],
  },
});
const SHOP = { key: "trap:ff-magasin", label_fr: "magasin", label_en: "un magasin is a shop", kind: "trap" };

export const KIT_HISTORIES = {
  none: {
    user: { ...plain, target_level: "B2" },
    home: { ...HISTORIES.none, date: day, readiness: null, daily_goal: minutes(0), rhythm: rhythm(cards(0, 0), 0), daily_pick: TRAP },
    session: { targets: TARGETS, answered: 0, practice: [SPEAK] },
  },
  threeDays: {
    user: { ...plain, target_level: "B2" },
    home: { ...move(HISTORIES.threeDays), date: day, readiness: null, daily_goal: minutes(4), rhythm: rhythm(cards(0, 5, 3), 0) },
    session: { answered: 2, practice: [SPEAK] },
  },
  fiveMonths: exam(months),
  quietYear: {
    user: { ...plain, target_level: "C1" },
    home: { ...move(HISTORIES.quietYear), date: day, readiness: null, daily_goal: minutes(0), rhythm: rhythm(cards(55, 5), 3) },
    session: { answered: 0, practice: [] },
  },
  done: {
    ...exam(months),
    home: { ...exam(months).home, daily_goal: minutes(19) },
    session: { targets: TARGETS, answered: 8, practice: [{ ...SPEAK, answer: { id: 5, status: "marked", given: "Hier soir, je suis allée au cinéma." } }], write: "marked" },
  },
  examTomorrow: exam(withExam(months, next)),
  oneLevel: {
    user: { ...plain, target_level: "B2" },
    home: { ...oneLevel, date: day, readiness: null, daily_goal: minutes(6), rhythm: rhythm(cards(12, 5), 6) },
    session: { targets: TARGETS, answered: 3, practice: [SPEAK] },
  },
  sameLevel: {
    user: { ...plain, target_level: "B1" },
    home: { ...sameLevel, date: day, readiness: null, daily_goal: minutes(0), rhythm: rhythm(cards(0, 0, 17), 0) },
    session: { targets: [SHOP], answered: 0, practice: [SPEAK] },
  },
  homeDown: { ...exam(months), home: { fails: true } },
  missing: {
    ...exam(months),
    home: { ...exam(months).home, path: null, compass: null, days: null, failed: ["path", "compass", "days"] },
  },
};
