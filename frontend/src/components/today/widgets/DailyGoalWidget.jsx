import { useId } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { DUE_LIMIT } from "../../../hooks/useHomeData";
import { useStartReview } from "../../../hooks/useStartReview";
import { GLASS_FOCUS, cx } from "../../ui";

/*
 * Daily Goal widget: a calm SVG progress ring for approximate minutes
 * practised today against User.daily_goal_minutes, plus clickable stats for
 * streak, core practice review (start / continue / weakest) and SRS flashcards.
 * Minutes are always labelled as approximate estimates.
 */

const RADIUS = 24;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const STAT_LINK =
  "group block min-w-0 rounded-sm text-left no-underline bg-transparent border-0 p-0 cursor-pointer " +
  `aria-disabled:cursor-default aria-disabled:opacity-60 ${GLASS_FOCUS}`;

const STAT_VALUE = "block text-h4 font-semibold leading-tight text-fg tabular-nums";
const STAT_LABEL = "mt-0.5 block text-caption leading-snug text-accent-strong group-hover:underline";

export function DailyGoalWidget({ dailyGoal, rhythm }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const titleId = useId();
  const { start, pending, message } = useStartReview();

  if (!dailyGoal) return null;

  const goal = Math.max(1, Number(dailyGoal.goal_minutes) || 15);
  const done = Math.max(0, Number(dailyGoal.estimated_minutes) || 0);
  const reached = Boolean(dailyGoal.goal_reached) || done >= goal;
  const ratio = Math.min(1, done / goal);
  const percent = Math.round(ratio * 100);
  const offset = CIRCUMFERENCE * (1 - ratio);

  // A streak of 0 is left out.
  const streak = rhythm?.streak > 0 ? rhythm.streak : null;
  const srsDue = typeof rhythm?.srs_due === "number" ? rhythm.srs_due : null;
  const review = rhythm?.core_review ?? null;

  let reviewAction = null;
  if (review && (review.due > 0 || review.open_review_id || review.has_practised)) {
    if (review.open_review_id) {
      reviewAction = {
        value: review.due > 0 ? review.due : "…",
        label: t("today.dailyGoal.practiceContinue"),
        onClick: () => navigate(`/today/review?id=${review.open_review_id}`),
      };
    } else if (review.due > 0) {
      reviewAction = {
        value: review.due,
        label: t("today.dailyGoal.practiceDue"),
        onClick: () => start("due"),
      };
    } else {
      reviewAction = {
        value: 0,
        label: t("today.dailyGoal.practiceWeakest"),
        onClick: () => start("weakest"),
      };
    }
  }

  const statCount = [streak !== null, reviewAction !== null, srsDue !== null].filter(Boolean).length;

  return (
    <section
      aria-labelledby={titleId}
      data-widget="daily_goal"
      className="glass flex min-w-0 flex-col justify-between rounded-panel p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={titleId} className="m-0 text-small font-semibold text-fg-2">
            {t("today.dailyGoal.title")}
          </h2>
          <p className="m-0 mt-1 text-h3 font-semibold leading-tight text-fg tabular-nums">
            {t("today.dailyGoal.approxMinutes", { count: done })}
          </p>
          <p className={cx("m-0 mt-0.5 text-caption", reached ? "font-medium text-ok" : "text-fg-2")}>
            {reached ? t("today.dailyGoal.goalReached") : t("today.dailyGoal.goalTarget", { count: goal })}
          </p>
        </div>
        <div
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={t("today.dailyGoal.ringLabel", { done, goal })}
          className="shrink-0"
        >
          <svg width={58} height={58} viewBox="0 0 60 60" className="-rotate-90" aria-hidden="true">
            <circle cx={30} cy={30} r={RADIUS} fill="none" strokeWidth={5} className="stroke-line-soft" />
            <circle
              cx={30}
              cy={30}
              r={RADIUS}
              fill="none"
              strokeWidth={5}
              strokeLinecap="round"
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={offset}
              className={cx(
                "transition-[stroke-dashoffset] duration-300 ease-out motion-reduce:transition-none",
                reached ? "stroke-ok" : "stroke-accent",
              )}
            />
          </svg>
        </div>
      </div>

      {statCount > 0 && (
        <div className="mt-3 border-t border-line-soft pt-2.5">
          <ul
            role="list"
            className="m-0 grid list-none auto-cols-fr grid-flow-col gap-2 p-0"
          >
            {streak !== null && (
              <li data-stat="streak" className="min-w-0">
                <Link to="/progress" className={STAT_LINK}>
                  <span className={STAT_VALUE}>{streak}</span>
                  <span className={STAT_LABEL}>{t("today.stats.streak", { count: streak })}</span>
                </Link>
              </li>
            )}
            {reviewAction && (
              <li data-stat="practice-review" className="min-w-0">
                <button
                  type="button"
                  aria-disabled={pending || undefined}
                  onClick={reviewAction.onClick}
                  className={STAT_LINK}
                >
                  <span className={STAT_VALUE}>{reviewAction.value}</span>
                  <span className={STAT_LABEL}>{reviewAction.label}</span>
                </button>
              </li>
            )}
            {srsDue !== null && (
              <li data-stat="cards" className="min-w-0">
                <Link to="/practice/srs" className={STAT_LINK}>
                  <span className={STAT_VALUE}>{srsDue >= DUE_LIMIT ? `${DUE_LIMIT}+` : srsDue}</span>
                  <span className={STAT_LABEL}>{t("today.dailyGoal.flashcardsDue")}</span>
                </Link>
              </li>
            )}
          </ul>
          {/* Always mounted and in the accessibility tree, so a message is
              announced when it arrives; empty, it takes no space. */}
          <p role="status" className={cx("m-0 text-caption text-fg", message && "mt-1")}>
            {message ? t(message) : ""}
          </p>
        </div>
      )}
    </section>
  );
}

export default DailyGoalWidget;
