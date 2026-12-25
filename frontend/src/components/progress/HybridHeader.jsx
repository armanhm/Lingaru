import { useTranslation } from "react-i18next";

/*
 * The learner's mode, streak (left out at 0) and XP on one quiet line.
 */
export default function HybridHeader({ user, stats }) {
  const { t, i18n } = useTranslation();
  const nf = new Intl.NumberFormat(i18n.language);
  const mode = user?.mode && ["general", "exam", "agentic"].includes(user.mode) ? user.mode : null;
  return (
    <div data-testid="progress-stats" className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
      {mode && <span className="text-small text-fg-2">{t(`progress.overview.mode.${mode}`)}</span>}
      {stats?.current_streak > 0 && (
        <p className="m-0 flex items-baseline gap-2">
          <span className="font-editorial text-[25px] leading-none text-accent-strong">{nf.format(stats.current_streak)}</span>
          <span className="text-small text-fg-2">{t("progress.overview.streak")}</span>
        </p>
      )}
      <p className="m-0 flex items-baseline gap-2">
        <span className="font-editorial text-[25px] leading-none text-accent-strong">{nf.format(stats?.total_xp ?? 0)}</span>
        <span className="text-small text-fg-2">{t("progress.overview.xp")}</span>
      </p>
    </div>
  );
}
