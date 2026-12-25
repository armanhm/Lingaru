import { useId } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { GLASS_FOCUS, cx } from "../../ui";

/*
 * 7-day Rhythm widget: calm local week strip with short weekday names
 * (Mon, Tue, Wed...), weekly XP and a link to Progress. Parses YYYY-MM-DD
 * as a local date so UTC offsets never shift the weekday label.
 */

function parseLocalIso(iso) {
  const parts = String(iso || "").split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function shortWeekday(dateObj, lang) {
  if (!dateObj) return "";
  return new Intl.DateTimeFormat(lang, { weekday: "short" }).format(dateObj).replace(/\.$/, "");
}

function fullDayLabel(dateObj, lang) {
  if (!dateObj) return "";
  return new Intl.DateTimeFormat(lang, { weekday: "long", day: "numeric", month: "long" }).format(dateObj);
}

export function RhythmWidget({ rhythm }) {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const days = rhythm?.week_days;

  if (!Array.isArray(days) || days.length === 0) return null;

  const lang = i18n.resolvedLanguage || i18n.language || "en";
  const nf = new Intl.NumberFormat(lang);
  const activeCount = days.filter((d) => d.active).length;
  const weekXp = Number(rhythm.week_xp) || 0;

  return (
    <section
      aria-labelledby={titleId}
      data-widget="rhythm"
      className="glass flex min-w-0 flex-col justify-between rounded-panel p-4"
    >
      <div className="min-w-0">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id={titleId} className="m-0 text-small font-semibold text-fg-2">
            {t("today.rhythm.title")}
          </h2>
          <span className="shrink-0 text-caption tabular-nums text-fg-2">
            {t("today.rhythm.weekXp", { xp: nf.format(weekXp) })}
          </span>
        </div>

        <p className="m-0 mt-1 text-h3 font-semibold leading-tight text-fg tabular-nums">
          {t("today.rhythm.daysActive", { active: activeCount })}
        </p>

        <ul role="list" aria-labelledby={titleId} className="m-0 mt-3 grid list-none grid-cols-7 gap-1 p-0">
          {days.map((day, idx) => {
            const parsed = parseLocalIso(day.date);
            const shortLabel = shortWeekday(parsed, lang);
            const fullLabel = fullDayLabel(parsed, lang) || day.date;
            // A day may be practised without any XP: the daily session gives none.
            const label =
              day.active && !day.xp
                ? t("today.rhythm.dayPractised", { day: fullLabel })
                : t("today.rhythm.dayLabel", { day: fullLabel, xp: nf.format(day.xp || 0) });
            const isToday = idx === days.length - 1;
            return (
              <li
                key={day.date}
                aria-label={label}
                className="flex min-w-0 flex-col items-center gap-1.5"
              >
                <span
                  aria-hidden="true"
                  className={cx(
                    "block size-2.5 rounded-full",
                    day.active ? "bg-accent" : "bg-line",
                    isToday && "ring-2 ring-accent/35 ring-offset-2 ring-offset-sheet",
                  )}
                />
                <span aria-hidden="true" className="text-[11px] leading-none text-fg-3">
                  {shortLabel}
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="mt-3 border-t border-line-soft pt-2">
        <Link
          to="/progress"
          className={cx(
            "inline-flex min-h-9 items-center rounded-sm text-caption font-medium text-accent-strong underline-offset-4 hover:underline",
            GLASS_FOCUS,
          )}
        >
          {t("today.rhythm.viewProgress")}
        </Link>
      </div>
    </section>
  );
}

export default RhythmWidget;
