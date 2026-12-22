import { useTranslation } from "react-i18next";
import { cx } from "../../ui";
import { DailyGoalWidget } from "./DailyGoalWidget";
import { DailyPickWidget } from "./DailyPickWidget";
import { RhythmWidget } from "./RhythmWidget";

/*
 * Calm 3-slot Bento widget board for Today (French learners). Renders only
 * widgets backed by real data from GET /api/core/home/ with no internal mode
 * caption above it. Hides itself while loading or on failure so the session
 * is never blocked.
 */
export function WidgetBoard({ home, className }) {
  const { t } = useTranslation();
  if (!home) return null;

  const hasAny = Boolean(home.daily_goal || home.daily_pick || home.rhythm?.week_days?.length);
  if (!hasAny) return null;

  return (
    <section aria-label={t("today.widgets.label")} className={cx("min-w-0", className)}>
      <div className="grid grid-cols-1 gap-3.5 md:auto-rows-fr md:grid-cols-2 lg:grid-cols-3">
        <DailyGoalWidget dailyGoal={home.daily_goal} rhythm={home.rhythm} />
        <DailyPickWidget pick={home.daily_pick} />
        <RhythmWidget rhythm={home.rhythm} />
      </div>
    </section>
  );
}

export default WidgetBoard;
