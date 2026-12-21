// The end line of a session or a review: "8 of 8 answered, 7 right", and
// ", 1 with help" when right answers came after a hint (they count as right
// in the score, but not as known).
export function scoreLine(t, { answered, total, score, helped = 0 }) {
  return helped > 0
    ? t("today.scoreLineHelped", { answered, total, count: score, helped })
    : t("today.scoreLine", { answered, total, count: score });
}
