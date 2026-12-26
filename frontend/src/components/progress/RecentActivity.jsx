import { useTranslation } from "react-i18next";
import { activityLabel } from "../../lib/activityLabel";
import { PageState } from "../patterns";
import { cx } from "../ui";

// Either side of a line can be a whole sentence, and text can be large: both
// wrap, and the right one goes under the left where there is no room beside it.
const WRAPS = "line-clamp-3 [overflow-wrap:anywhere]";

/*
 * The week at a glance, from the trend report (weekly_report in
 * apps/gamification/trend.py): the busiest activities, a couple of the
 * week's mistakes, which come without a date, and a streak of three days or
 * more. `trend` is undefined while it is loading and null when it failed. The
 * loading line is no status of its own: the page's is announced already.
 */
export default function RecentActivity({ trend }) {
  const { t, i18n } = useTranslation();
  const nf = new Intl.NumberFormat(i18n.language);
  const rows = [];
  (trend?.top_activities || []).slice(0, 2).forEach((a) => {
    rows.push({
      key: `a-${a.activity_type}`,
      when: t("progress.overview.recent.perWeek", { count: a.count || 0 }),
      text: activityLabel(a.activity_type, t("gamification.activities", { returnObjects: true }), a.activity_type),
      score: t("progress.history.xp", { xp: nf.format(a.total) }),
    });
  });
  (trend?.sample_mistakes || []).slice(0, 2).forEach((m, i) => {
    rows.push({
      key: `m-${i}`,
      when: t("progress.overview.recent.recently"),
      text: m.user_answer
        ? t("progress.overview.recent.errorText", { text: m.user_answer })
        : t("progress.overview.recent.recentError"),
      score: m.correct_answer ? `→ ${m.correct_answer}` : t("progress.overview.recent.toReview"),
    });
  });
  if (trend?.streak >= 3) {
    rows.push({
      key: "streak",
      when: t("progress.overview.recent.today"),
      text: t("progress.overview.recent.streakDays", { count: trend.streak }),
      score: "",
    });
  }
  return (
    <section data-testid="progress-recent" aria-label={t("progress.overview.recent.title")}>
      <p className="m-0 mb-2 text-small text-fg-2">{t("progress.overview.recent.title")}</p>
      {trend === undefined ? (
        <p className="m-0 text-small text-fg-2">{t("common.loading")}</p>
      ) : trend === null ? (
        <PageState kind="error" on="panel" message={t("progress.overview.recent.error")} />
      ) : rows.length === 0 ? (
        <p className="m-0 text-fg-3">{t("progress.overview.recent.noneYet")}</p>
      ) : (
        <ul role="list" className="m-0 flex list-none flex-col gap-3 p-0">
          {rows.slice(0, 5).map((r) => (
            <li key={r.key} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="min-w-0 flex-[1_1_10rem]">
                <span className={cx("text-fg", WRAPS)}>{r.text}</span>
                <span className="block text-small text-fg-3">{r.when}</span>
              </span>
              {r.score && <span className={cx("text-small text-fg-2", WRAPS)}>{r.score}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
