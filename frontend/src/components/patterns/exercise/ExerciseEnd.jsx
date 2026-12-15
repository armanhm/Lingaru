import { useId } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ExerciseCard } from "./ExerciseCard";
import { EXERCISE_ACTION } from "./styles";

/*
 * The calm end of an exercise, in its card: how many were right out of how
 * many, how many to review, then "Again" (to `againTo`, which starts a new
 * round) and the way back (to `backTo`, "Back to Practice" unless
 * `backLabel` says otherwise). No confetti: the session simply ends.
 */
export function ExerciseEnd({ right, total, review, againTo, backTo, backLabel }) {
  const { t } = useTranslation();
  const titleId = useId();

  return (
    <ExerciseCard labelledBy={titleId}>
      <h2 id={titleId} className="m-0 text-h2 text-fg">
        {t("exercise.end.title")}
      </h2>
      <p className="m-0 mt-3 text-body text-fg">{t("exercise.end.right", { count: right, total })}</p>
      <p className="m-0 mt-1 text-body text-fg-2">
        {review > 0 ? t("exercise.end.review", { count: review }) : t("exercise.end.reviewNone")}
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link to={againTo} className={EXERCISE_ACTION.secondary}>
          {t("exercise.end.again")}
        </Link>
        <Link to={backTo} className={EXERCISE_ACTION.primary}>
          {backLabel ?? t("common.backToPractice")}
        </Link>
      </div>
    </ExerciseCard>
  );
}

export default ExerciseEnd;
