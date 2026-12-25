/*
 * The flashcards a day to expect in the second and third month, by how sure the
 * learner wants to be (`srs_target`) and the new words a day, rounded to five.
 * From a simulation with the server's own schedule and day rules, at most 60
 * cards a day (docs/specs/progress-srs.md, "The flashcards page"). At 60 the day
 * is full and brings fewer new words than chosen, which is why 10 and 20 can show
 * the same number; the hint in Settings says so. Without new
 * words the work depends on the words met so far, so there is no number.
 */
const CARDS_A_DAY = {
  85: { 5: 30, 10: 55, 20: 60 },
  90: { 5: 35, 10: 60, 20: 60 },
  95: { 5: 50, 10: 60, 20: 60 },
};

export const cardsADay = (target, newWords) => CARDS_A_DAY[target]?.[newWords] ?? null;
