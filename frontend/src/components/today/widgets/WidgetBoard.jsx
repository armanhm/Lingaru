import { useTranslation } from "react-i18next";
import { cx } from "../../ui";
import { DailyGoalWidget } from "./DailyGoalWidget";
import { DailyPickWidget } from "./DailyPickWidget";
import { QuickAskWidget } from "./QuickAskWidget";
import { ReadinessWidget } from "./ReadinessWidget";
import { RhythmWidget } from "./RhythmWidget";
import { resolveWidgets } from "./widgetConfig";

/*
 * Calm Bento widget board for Today (French learners). Renders visible widgets
 * in the learner's saved order (or mode default for general, exam, agentic)
 * with no internal mode caption above it. Hides itself while loading, on
 * failure, or when all widgets are hidden so the session is never blocked.
 */
function renderWidget(id, home) {
  switch (id) {
    case "daily_goal":
      return home.daily_goal ? (
        <DailyGoalWidget key={id} dailyGoal={home.daily_goal} rhythm={home.rhythm} />
      ) : null;
    case "word_of_day":
      return home.daily_pick?.headword ? (
        // By word too: on a page open past 03:00 the next day's word starts afresh.
        <DailyPickWidget key={`${id}:${home.daily_pick.point_key ?? home.daily_pick.headword}`} pick={home.daily_pick} />
      ) : null;
    case "rhythm":
      return home.rhythm?.week_days?.length ? (
        <RhythmWidget key={id} rhythm={home.rhythm} />
      ) : null;
    case "readiness":
      return home.readiness ? (
        <ReadinessWidget key={id} readiness={home.readiness} />
      ) : null;
    case "quick_ask":
      return <QuickAskWidget key={id} quickAsk={home.quick_ask} />;
    default:
      return null;
  }
}

export function WidgetBoard({ home, user, className }) {
  const { t } = useTranslation();
  if (!home) return null;

  const { visible } = resolveWidgets(user);
  const cards = visible.map((id) => renderWidget(id, home)).filter(Boolean);
  if (cards.length === 0) return null;

  const gridCols =
    cards.length === 1
      ? "grid-cols-1"
      : cards.length === 2
        ? "grid-cols-1 md:auto-rows-fr md:grid-cols-2"
        : "grid-cols-1 md:auto-rows-fr md:grid-cols-2 lg:grid-cols-3";

  return (
    <section aria-label={t("today.widgets.label")} className={cx("min-w-0", className)}>
      <div className={cx("grid gap-3.5", gridCols)}>{cards}</div>
    </section>
  );
}

export default WidgetBoard;
