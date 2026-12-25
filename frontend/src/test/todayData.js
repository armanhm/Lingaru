// Made-up data of the first page and its session, for the tests of both pages:
// GET /core/home/ and GET /core/today/, as whole replies with parts replaced.

// Seven weeks of practice, on the path and in the days, up to 1 December 2026.
const PATH = {
  start: { date: "2026-10-14", level: "A2" },
  goal: { level: "B2", nclc: null, source: "target_level", date: null, date_passed: false, reached: false },
  today: "2026-12-01",
  unit: "day",
  active: ["2026-10-14", "2026-10-15", "2026-10-16", "2026-11-28", "2026-11-30", "2026-12-01"],
  moments: [],
  status: [],
};
const COMPASS = [
  { skill: "listening", value: 60, answers: 40, needed: 10 },
  { skill: "reading", value: 80, answers: 20, needed: 10 },
  { skill: "writing", value: 55, answers: 8, needed: 3 },
  { skill: "speaking", value: null, answers: 2, needed: 3 },
  { skill: "structures", value: 70, answers: 100, needed: 10 },
];
const DAYS = {
  from: "2026-11-23",
  to: "2026-12-01",
  first: "2026-10-14",
  counts: [0, 0, 0, 0, 0, 4, 0, 7, 2],
  current: 2,
  best: 5,
};

export const homeData = (over = {}) => ({
  date: "2026-12-01",
  path: PATH,
  compass: COMPASS,
  days: DAYS,
  failed: [],
  readiness: null,
  daily_goal: {
    goal_minutes: 15,
    estimated_minutes: 0,
    activities_today: 0,
    goal_reached: false,
  },
  rhythm: {
    streak: 5,
    longest_streak: 12,
    srs_due: 6,
    core_review: { due: 0, next_due_at: null, has_practised: false, open_review_id: null },
    week_xp: 90,
    week_days: [
      { date: "2026-11-25", active: true, xp: 20 },
      { date: "2026-11-26", active: false, xp: 0 },
      { date: "2026-11-27", active: true, xp: 15 },
      { date: "2026-11-28", active: true, xp: 25 },
      { date: "2026-11-29", active: false, xp: 0 },
      { date: "2026-11-30", active: true, xp: 30 },
      { date: "2026-12-01", active: false, xp: 0 },
    ],
  },
  daily_pick: {
    kind: "word",
    point_key: "word:flaner",
    vocab_id: 1,
    headword: "flâner",
    meaning: "to stroll",
    pronunciation: "flɑ.ne",
    example: "J'aime flâner le soir.",
    source: "lesson",
    source_id: 4,
    reason: "at_your_level",
    saved_to_srs: false,
  },
  ...over,
});
export const homeReply = (over) => ({ data: homeData(over) });

export const session = (over = {}) => ({
  id: 7,
  date: "2026-12-01",
  status: "full",
  minutes: 6,
  article: {
    id: 1,
    title: "Le marché du matin",
    article_fr: "Le marché ouvre tôt.",
    article_en: "The market opens early.",
    key_vocabulary: [
      { fr: "le marché", en: "market" },
      { fr: "ouvrir" },
    ],
  },
  weather: {
    city: "Paris",
    condition: "rain",
    low: 4,
    high: 9,
    text_fr: "À Paris aujourd'hui, il pleut.",
    text_en: "In Paris today, it is raining.",
    words: [
      { fr: "la pluie", en: "rain" },
      { fr: "un parapluie", en: "an umbrella" },
      { fr: "il pleut", en: "it is raining" },
    ],
  },
  items: [
    { id: "q1", kind: "mcq", prompt: "Quel est le bon article ?", options: ["le", "la"], lang: "fr" },
    { id: "q2", kind: "true_false", prompt: "Le marché ouvre tard." },
    { id: "q3", kind: "short", prompt: "Écrivez : the sun" },
  ],
  examples: [{ fr: "Il pleut.", en: "It rains.", point: "" }],
  steps: ["Chose 2 of your recurring mistakes: a, b", "Wrote 3 questions"],
  answered: 0,
  total: 3,
  score: 0,
  targets: [],
  returning_mistakes: 2,
  ...over,
});
export const reply = (over) => ({ data: session(over) });
