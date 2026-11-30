// What a French teacher writes inside the mark for each badge rule. These are
// the notebook's own words: the same for every learner, never translated.
const WORDS = {
  quizzes_completed_1: "Vu",
  quizzes_completed_50: "50",
  perfect_quizzes_1: "20/20",
  streak_days_7: "7 j.",
  streak_days_30: "30 j.",
  total_xp_1000: "B",
  total_xp_10000: "TB",
  ai_conversations_10: "Oral",
  level_500: "A",
  level_10000: "E",
};

/** A stable key for a badge's translations: "<criteria_type>_<criteria_value>". */
export function badgeKey(badge) {
  return `${badge.criteria_type}_${badge.criteria_value}`;
}

/** The word inside the badge's mark; "Vu" for a rule without its own word. */
export function markWord(badge) {
  return WORDS[badgeKey(badge)] ?? "Vu";
}
