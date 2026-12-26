import { useId, useRef } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { frenchSpaces } from "../../lib/text";
import { cx } from "../ui/cx";
import { SECONDARY } from "./buttons";
import { CRITERIA, GradingResult } from "./GradingResult";

// The grade is drawn in the app's colours; here they are the exam's, which
// stay light in the dark theme.
const EXAM_COLOURS =
  "[--glass-edge:var(--exam-line)] [--pp-fg:var(--exam-ink)] [--pp-fg-2:var(--exam-ink-2)] " +
  "[--pp-accent:var(--exam-accent)] [--pp-accent-strong:var(--exam-accent)] " +
  "[--pp-err:var(--exam-bad)] [--pp-ok:var(--exam-ok,var(--color-ok-700))]";

// The most a task taken on its own can show (the server holds the level there);
// task 3 has no ceiling.
const TASK_CEILING = { 1: "B1", 2: "B2" };

/**
 * The result of a writing exam: the total out of 20 with the estimated level
 * (and, for a task 1 or 2 taken alone, the most that task can show)
 * and how the clock ran (once every task is graded), then each task with the
 * learner's text, its word count and its grade (in French, the grader's
 * French feedback). A task whose grading failed or stalled offers
 * `onRetry(response_id)`; `retryFailedId` is the response whose retry could
 * not be started. A training (`kind`) says that it was done with help, in
 * place of the clock, and leads back to training.
 *
 * One status stays in place for the grading line: it says the marking goes
 * on, then announces the total once it is there (screen readers only, the
 * total being on screen above).
 */
export function WritingReview({ result, onRetry, retryFailedId = null }) {
  const { t, i18n } = useTranslation();
  const alone = result.kind === "exam_short" ? result.tasks?.[0]?.task_number : null;
  const ceiling = TASK_CEILING[alone];
  const training = result.kind === "training";
  const score = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(result.score ?? 0);

  return (
    <div className="text-exam-ink">
      <h2 className="text-h3 text-exam-ink">{t("examMode.review.title")}</h2>
      {result.status === "done" && (
        <div className="mt-3 grid gap-1 text-body">
          <p className="text-h4 font-semibold">
            {t("examMode.writing.total", { score, max: result.max_score })}
          </p>
          {result.cefr_estimate && <p>{t("examMode.review.level", { level: result.cefr_estimate })}</p>}
          {result.cefr_estimate && ceiling && (
            <p className="text-small text-exam-ink-2">{t("examMode.writing.ceiling", { n: alone, level: ceiling })}</p>
          )}
          <p>
            {training && t("examTraining.notCounted")}
            {!training &&
              (result.timed
                ? t("examMode.review.timed", { count: result.pause_count ?? 0 })
                : t("examMode.review.untimed"))}
          </p>
        </div>
      )}
      <p role="status" className={result.status === "grading" ? "mt-3 text-body text-exam-ink-2" : "sr-only"}>
        {result.status === "grading" && t("examMode.writing.grading")}
        {result.status === "done" && t("examMode.writing.result", { score, max: result.max_score })}
      </p>
      {(result.tasks ?? []).map((task) => (
        <Task key={task.exercise_id} task={task} onRetry={onRetry} retryFailed={retryFailedId === task.response_id} />
      ))}
      <Link
        to={training ? `/exam-prep/${result.section}/training` : `/exam-prep/${result.section}`}
        className={cx(SECONDARY, "mt-8 no-underline")}
      >
        {t(training ? "examTraining.again" : "examMode.page.back")}
      </Link>
    </div>
  );
}

function Task({ task, onRetry, retryFailed }) {
  const { t } = useTranslation();
  const headingId = useId();
  const headingRef = useRef(null);
  const failed = task.grading_status === "failed" || task.stalled;

  const retry = () => {
    // The button goes while the task is graded again: the heading holds focus.
    headingRef.current?.focus();
    onRetry(task.response_id);
  };

  let grade;
  if (task.grading?.empty) {
    grade = <p className="mt-3 text-body font-semibold">{t("examMode.writing.emptyTask")}</p>;
  } else if (task.grading_status === "done") {
    grade = (
      <div className={EXAM_COLOURS}>
        <GradingResult
          grading={task.grading ?? {}}
          criteria={CRITERIA.EE}
          feedbackLang="fr"
          scoreNote={task.grading?.capped ? t("examMode.writing.capped") : null}
        />
      </div>
    );
  } else if (failed && task.response_id) {
    grade = (
      <div className="mt-3">
        <p className="text-body text-exam-bad">{t("examMode.writing.unavailable")}</p>
        {retryFailed && (
          <p role="alert" className="mt-1 text-body text-exam-bad">
            {t("examMode.writing.retryFailed")}
          </p>
        )}
        <button type="button" onClick={retry} className={cx(SECONDARY, "mt-2")}>
          {t("examMode.page.retry")}
        </button>
      </div>
    );
  } else {
    grade = <p className="mt-3 text-body text-exam-ink-2">{t("examMode.writing.grading")}</p>;
  }

  return (
    <section aria-labelledby={headingId} className="mt-6 border-t border-exam-line pt-4">
      <h3 id={headingId} ref={headingRef} tabIndex={-1} className="text-h4 text-exam-ink focus:outline-hidden">
        {t("examMode.writing.task", { n: task.task_number })}
      </h3>
      <p lang="fr" className="mt-1 text-body font-semibold text-exam-ink">
        {frenchSpaces(task.title, "fr")}
      </p>
      {task.text && (
        <p lang="fr" className="mt-2 whitespace-pre-wrap break-words rounded-md border border-exam-line p-3 text-body">
          {task.text}
        </p>
      )}
      <p className="mt-2 text-small text-exam-ink-2">
        {t("examMode.writing.expected", { count: task.word_count, min: task.word_min, max: task.word_max })}
      </p>
      {grade}
    </section>
  );
}
