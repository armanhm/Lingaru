import { useId } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ExerciseCard } from "./ExerciseCard";
import { EXERCISE_ACTION } from "./styles";

/*
 * The calm end of an exercise, in its card: how many were right out of how
 * many, how many to review, then "Again" and the way back (to `backTo`,
 * "Back to Practice" unless `backLabel` says otherwise). No confetti: the
 * session simply ends.
 *
 * "Again" is a button that calls `onAgain`: the page starts a new round
 * itself (for example by remounting its round with a new key) and asks for
 * its items anew. Nothing depends on the address, so it works the same on
 * any route. The button goes away with the end, so the page hands focus to
 * the new round's card once it shows (focusExerciseCard).
 *
 * Three optional extras, for a page with more to say at its end: `children`
 * is drawn under the counts (for example each answer of the round),
 * `action` (a link or button styled EXERCISE_ACTION.secondary) joins the
 * row between Again and the way back, and `summary` (a node) is drawn in
 * place of the two count lines, for a page whose result is not a count of
 * right answers (for example "6 pairs in 9 moves"). Without them the end is
 * as above.
 */
export function ExerciseEnd({ right, total, review, onAgain, backTo, backLabel, children, action, summary }) {
  const { t } = useTranslation();
  const titleId = useId();

  return (
    <ExerciseCard labelledBy={titleId}>
      <h2 id={titleId} className="m-0 text-h2 text-fg">
        {t("exercise.end.title")}
      </h2>
      {summary ? (
        <div className="mt-3">{summary}</div>
      ) : (
        <>
          <p className="m-0 mt-3 text-body text-fg">{t("exercise.end.right", { count: right, total })}</p>
          <p className="m-0 mt-1 text-body text-fg-2">
            {review > 0 ? t("exercise.end.review", { count: review }) : t("exercise.end.reviewNone")}
          </p>
        </>
      )}
      {children && <div className="mt-6">{children}</div>}
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <button type="button" onClick={onAgain} className={EXERCISE_ACTION.secondary}>
          {t("exercise.end.again")}
        </button>
        {action}
        <Link to={backTo} className={EXERCISE_ACTION.primary}>
          {backLabel ?? t("common.backToPractice")}
        </Link>
      </div>
    </ExerciseCard>
  );
}

export default ExerciseEnd;
