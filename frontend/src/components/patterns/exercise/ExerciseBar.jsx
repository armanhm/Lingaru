import { useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { cx } from "../../ui";
import { ProgressBar } from "../../ui/ProgressBar";
import { CloseIcon } from "../../icons";
import { useExerciseKeys } from "./useExerciseKeys";

/*
 * The slim bar of an exercise (a page under <Surface sky focus>, where the
 * header and the menu step aside): a round Leave button, the exercise's name,
 * a progress bar and "4 of 12". It is sticky at the top of the scroll area,
 * never fixed, and it is glass, so whatever scrolls under it stays legible.
 * Escape leaves too, except in a text field (useExerciseKeys). Leaving asks
 * nothing: an exercise saves each answer as it goes.
 * Until the total is known (0), only Leave and the name show.
 * `titleId` (optional) is the name's id, for a card that holds several
 * prompts and so is named by the exercise (ExerciseCard labelledBy).
 * `onLeave` (optional) takes the place of leaving, for the button and Escape: a
 * page that must save first leaves by itself.
 */
export function ExerciseBar({ title, done = 0, total = 0, backTo, titleId, onLeave }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const leave = useCallback(() => navigate(backTo), [navigate, backTo]);
  useExerciseKeys({ onLeave: onLeave ?? leave });

  const count = total > 0 ? t("exercise.progress", { done, total }) : null;

  return (
    <div className="sticky top-0 z-10 pt-3 pb-2">
      <div className="glass mx-auto flex max-w-3xl items-center gap-3 rounded-full p-1.5 pr-4 sm:gap-4">
        <Link
          to={backTo}
          onClick={(e) => {
            // A click that opens a new tab leaves nothing.
            if (!onLeave || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            onLeave();
          }}
          aria-label={t("exercise.leave")}
          className={cx(
            "glass-control flex size-11 shrink-0 items-center justify-center text-fg",
            "transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-(--control-hover)",
            "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent",
          )}
        >
          <CloseIcon mono size={20} />
        </Link>
        <h1 id={titleId} className="m-0 min-w-0 shrink truncate text-small font-semibold text-fg">{title}</h1>
        {count && (
          <>
            <ProgressBar value={done / total} label={count} className="min-w-10 flex-1" />
            <span aria-hidden="true" className="shrink-0 text-small tabular-nums text-fg-2">
              {count}
            </span>
          </>
        )}
      </div>
    </div>
  );
}

export default ExerciseBar;
