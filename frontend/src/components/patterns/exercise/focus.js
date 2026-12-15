import { FOCUS_SKIP_TARGET } from "../../shell/surfaceContext";

/*
 * Moves focus to the exercise card (ExerciseCard, tabIndex -1). Call it after
 * a step that removes the control that had focus (a reveal, an answer, the
 * end), so keyboard and screen-reader users stay in the exercise instead of
 * falling back to the page's body. Not on the first load: that would move
 * focus before the learner did anything.
 */
export function focusExerciseCard() {
  document.getElementById(FOCUS_SKIP_TARGET)?.focus();
}
