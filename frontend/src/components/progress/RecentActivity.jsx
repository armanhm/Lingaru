import { useTranslation } from "react-i18next";
import { activityLabel } from "../../lib/activityLabel";

function useTimeAgo() {
  const { t, i18n } = useTranslation();
  return (iso) => {
    if (!iso) return t("progress.overview.recent.recently");
    const d = new Date(iso);
    const diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return t("progress.overview.recent.now");
    if (diff < 3600) return t("progress.overview.recent.minutes", { count: Math.floor(diff / 60) });
    if (diff < 86400) return t("progress.overview.recent.hours", { count: Math.floor(diff / 3600) });
    if (diff < 86400 * 2) return t("progress.overview.recent.yesterday");
    if (diff < 86400 * 7) return t("progress.overview.recent.days", { count: Math.floor(diff / 86400) });
    return d.toLocaleDateString(i18n.language, { day: "numeric", month: "short" });
  };
}

/*
 * The week at a glance, from the trend report: the busiest activities, a
 * couple of recent mistakes and a streak of three days or more.
 */
export default function RecentActivity({ trend }) {
  const { t } = useTranslation();
  const timeAgo = useTimeAgo();
  const rows = [];
  (trend?.top_activities || []).slice(0, 2).forEach((a) => {
    rows.push({
      key: `a-${a.activity_type}`,
      when: t("progress.overview.recent.perWeek", { count: a.count || 0 }),
      text: activityLabel(a.activity_type, t("gamification.activities", { returnObjects: true }), a.activity_type),
      score: `+${a.total_xp ?? a.xp ?? 0} XP`,
    });
  });
  (trend?.sample_mistakes || []).slice(0, 2).forEach((m, i) => {
    rows.push({
      key: `m-${i}`,
      when: timeAgo(m.created_at || m.timestamp),
      text: m.user_text
        ? t("progress.overview.recent.errorText", { text: m.user_text })
        : m.context || t("progress.overview.recent.recentError"),
      score: m.correct_text ? `→ ${m.correct_text}` : t("progress.overview.recent.toReview"),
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
            <li key={r.key} className="flex items-baseline justify-between gap-3">
              <span className="min-w-0">
                <span className="block truncate text-fg">{r.text}</span>
                <span className="block text-small text-fg-3">{r.when}</span>
              </span>
              {r.score && <span className="shrink-0 text-small text-fg-2">{r.score}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
