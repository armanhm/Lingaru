import { useTranslation } from "react-i18next";
import { cx } from "../../ui";
import { YouPanel } from "../../you/YouPanel";

const percent = (rate) => Math.round(rate * 100);

// "YYYY-MM-DD" as a short local date ("Oct 26", "26 oct."), never shifted by a time zone.
function shortDate(start, lang) {
  const [y, m, d] = start.split("-").map(Number);
  return new Intl.DateTimeFormat(lang, { day: "numeric", month: "short" }).format(new Date(y, m - 1, d));
}

/*
 * "Mistakes that came back": eight weekly bars, oldest first, from plain
 * divs. Every week has a track; a counted week fills it to its rate (a rate
 * of 50% or more fills it, lower rates are drawn against 50%), a week without enough answers leaves it
 * empty. The bars are hidden from assistive technology, which reads a list
 * of the weeks instead; the caption compares the latest counted week (this
 * week when it counts) with the first counted one. The whole is one glass
 * panel (YouPanel) under its heading and window line.
 */
export default function CameBackChart({ weeks, enough }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;

  const counted = weeks.map((w, i) => ({ ...w, i })).filter((w) => w.rate != null);
  const showChart = enough && counted.length >= 2;

  let caption = t("report.cameBack.notEnough");
  let latestIndex = -1;
  if (showChart) {
    const first = counted[0];
    const latest = counted[counted.length - 1];
    latestIndex = latest.i;
    const when = latest.i === weeks.length - 1 ? t("report.cameBack.thisWeek") : t("report.cameBack.latestWeek");
    const rate = percent(latest.rate);
    const from = percent(first.rate);
    const trend = rate < from ? "down" : rate > from ? "up" : "same";
    caption = t(`report.cameBack.${trend}`, { when, rate, first: from });
  }
  const top = Math.max(0.5, ...counted.map((w) => w.rate));

  return (
    <YouPanel title={t("report.cameBack.title")} description={t("report.cameBack.window")}>
      {showChart && (
        <>
          <div aria-hidden="true" className="mb-2 flex h-14 max-w-[260px] items-end gap-1.5">
            {weeks.map((w, i) => (
              <div
                key={w.start}
                data-testid="came-back-bar"
                data-counted={w.rate != null ? "true" : "false"}
                className="relative h-full min-w-0 flex-1 overflow-hidden rounded-t-[2px] border border-line"
              >
                {w.rate != null && (
                  <div
                    className={cx("absolute inset-x-0 bottom-0", i === latestIndex ? "bg-accent" : "bg-accent/35")}
                    style={{ height: `${(w.rate / top) * 100}%`, minHeight: 2 }}
                  />
                )}
              </div>
            ))}
          </div>
          <ul role="list" aria-label={t("report.cameBack.byWeek")} className="sr-only">
            {weeks.map((w) => {
              const date = shortDate(w.start, lang);
              return (
                <li key={w.start}>
                  {w.rate != null
                    ? t("report.cameBack.week", { date, rate: percent(w.rate) })
                    : t("report.cameBack.weekEmpty", { date })}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p className="m-0 text-small text-fg-2">{caption}</p>
    </YouPanel>
  );
}
