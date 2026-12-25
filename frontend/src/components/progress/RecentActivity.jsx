import { useTranslation } from "react-i18next";
import { activityLabel } from "../../lib/activityLabel";
import { cx } from "../ui";

const SENTENCE = "line-clamp-3 [overflow-wrap:anywhere]";

/*
 * The week at a glance, from the trend report (weekly_report in
 * apps/gamification/trend.py): the busiest activities, a couple of the
 * week's mistakes, which come without a date, and a streak of three days or
 * more.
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
      // Either side can be a whole sentence: the correction goes under the
      // mistake when there is no room beside it.
      sentence: true,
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
      {rows.length === 0 ? (
        <p className="m-0 text-fg-3">{t("progress.overview.recent.noneYet")}</p>
      ) : (
        <ul role="list" className="m-0 flex list-none flex-col gap-3 p-0">
          {rows.slice(0, 5).map((r) => (
            <li
              key={r.key}
              className={cx("flex items-baseline justify-between gap-x-3 gap-y-1", r.sentence && "flex-wrap")}
            >
              <span className={cx("min-w-0", r.sentence && "flex-[1_1_12rem]")}>
                <span className={cx("text-fg", r.sentence ? SENTENCE : "block truncate")}>{r.text}</span>
                <span className="block text-small text-fg-3">{r.when}</span>
              </span>
              {r.score && (
                <span className={cx("text-small text-fg-2", r.sentence ? SENTENCE : "shrink-0")}>{r.score}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
