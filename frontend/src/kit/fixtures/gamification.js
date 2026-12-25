// The Progress page: XP, marks, the ranking, the history and how well the words
// are known. Made-up learners only.
import { sceneOf } from "./flashcards";

const daysAgo = (n, hour = 18) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(hour, 15, 0, 0);
  return d.toISOString();
};

// A streak that is not a multiple of seven, so no celebration covers a frame.
const STATS = {
  total_xp: 2340,
  level: 4,
  level_name: "Voyageur",
  current_streak: 5,
  longest_streak: 12,
  rank: 2,
  next_level: 5,
  xp_to_next_level: 160,
};

const badge = (id, criteria_type, criteria_value, extra) => ({
  id,
  name: `${criteria_type} ${criteria_value}`,
  description: "",
  icon: "trophy",
  criteria_type,
  criteria_value,
  ...extra,
});

const BADGES = {
  earned: [
    badge(1, "quizzes_completed", 1, { earned_at: daysAgo(80) }),
    badge(2, "perfect_quizzes", 1, { earned_at: daysAgo(61) }),
    badge(3, "streak_days", 7, { earned_at: daysAgo(30) }),
    badge(4, "total_xp", 1000, { earned_at: daysAgo(19) }),
  ],
  available: [
    badge(5, "quizzes_completed", 50, { current_value: 31 }),
    badge(6, "streak_days", 30, { current_value: 5 }),
    badge(7, "total_xp", 10000, { current_value: 2340 }),
    badge(8, "ai_conversations", 10, { current_value: 6 }),
  ],
};

const LEADERS = [
  { username: "julien", total_xp: 3120, level: 5, current_streak: 9 },
  { username: "camille", total_xp: 2340, level: 4, current_streak: 5 },
  { username: "ines", total_xp: 1985, level: 4, current_streak: 2 },
  { username: "thomas", total_xp: 1240, level: 3, current_streak: 1 },
  { username: "sofia", total_xp: 860, level: 2, current_streak: 3 },
];

const HISTORY = [
  { id: 101, activity_type: "quiz_perfect", xp_amount: 30, description: "Perfect quiz", created_at: daysAgo(0, 9) },
  { id: 100, activity_type: "srs_review", xp_amount: 12, description: "Flashcards", created_at: daysAgo(0, 8) },
  { id: 99, activity_type: "dictation", xp_amount: 15, description: "Dictation", created_at: daysAgo(1) },
  { id: 98, activity_type: "mini_game_gender_snap", xp_amount: 10, description: "Gender snap", created_at: daysAgo(1, 12) },
  { id: 97, activity_type: "ai_conversation", xp_amount: 20, description: "Conversation", created_at: daysAgo(2) },
  { id: 96, activity_type: "streak_bonus", xp_amount: 25, description: "Streak bonus", created_at: daysAgo(3) },
];

// The keys the backend sends (weekly_report in apps/gamification/trend.py).
const TREND = {
  week: { total_xp: 185 },
  streak: 5,
  top_activities: [
    { activity_type: "srs_review", total: 72, count: 6 },
    { activity_type: "quiz_correct", total: 48, count: 4 },
  ],
  sample_mistakes: [
    { user_answer: "je suis allé au le marché", correct_answer: "je suis allé au marché", mistake_type: "other" },
  ],
};

// How well the words are known: after some months, in the first days
// (/progress?scene=firstWords) and before the first word (?scene=noWords).
const WORD_COUNTS = {
  months: [61, 93, 58, 28],
  firstWords: [5, 0, 0, 0],
  noWords: [0, 0, 0, 0],
};
const HARD_WORDS = [
  { id: 1, fr: "le théâtre", en: "theatre" },
  { id: 2, fr: "pourtant", en: "however" },
  { id: 3, fr: "un article", en: "article" },
];

function knownWords({ learner }) {
  const scene = sceneOf(WORD_COUNTS, "months");
  const [fresh, settling, known, lasting] = WORD_COUNTS[scene];
  const other = learner === "en" ? "fr" : "en";
  return {
    total: fresh + settling + known + lasting,
    mastered: known + lasting,
    groups: Object.entries({ fresh, settling, known, lasting }).map(([key, count]) => ({ key, count })),
    hardest: scene === "months" ? HARD_WORDS.map((w) => ({ id: w.id, word: w[learner], translation: w[other] })) : [],
  };
}

export const gamificationRoutes = [
  { method: "get", path: "/progress/srs/words/", reply: knownWords },
  { method: "get", path: "/gamification/stats/", reply: () => STATS },
  { method: "get", path: "/gamification/badges/", reply: () => BADGES },
  { method: "get", path: "/gamification/leaderboard/", reply: () => ({ count: LEADERS.length, results: LEADERS }) },
  { method: "get", path: "/gamification/history/", reply: () => ({ count: HISTORY.length, results: HISTORY }) },
  { method: "get", path: "/gamification/trend/", reply: () => TREND },
];
