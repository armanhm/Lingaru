import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { addDays, daysBetween, fullDay, monthName, weekdayInitials } from "../../../lib/dayText";
import { GLASS_FOCUS, cx } from "../../ui";
import { Card } from "./Card";

/*
 * The learner's days, one square each, darker with more practice, today
 * outlined. The first weeks read like a calendar page, a week in a row; from
 * the sixth week on each week is a column, up to twelve. No square stands
 * before the first day of practice.
 *
 * A square says its day when it is pointed at, touched or focused; the squares
 * are one stop of the tab key, and the arrows move between them. Below, the
 * days in a row and the best run; a run that has ended shows only the best.
 */
const CALENDAR_WEEKS = 5;
// A new calendar page shows this many weeks, those to come as open squares.
const PAGE_WEEKS = 4;
// From how many answers on a square takes its second, third and fourth step.
const STEPS = [3, 6, 10];
const step = (count) => (count === 0 ? 0 : 1 + STEPS.filter((from) => count >= from).length);

const MOVES = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

export function Days({ days, today, titleRef }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;
  const titleId = useId();
  const grid = useRef(null);
  const [near, setNear] = useState(null);

  const from = days?.from ?? addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  const to = days?.to ?? today;
  const first = days?.first ?? today;
  const last = daysBetween(from, to);
  const start = Math.max(0, daysBetween(from, first));
  const weeks = Math.floor(last / 7) + 1;
  const calendar = weeks <= CALENDAR_WEEKS;
  const slots = 7 * (calendar ? Math.max(weeks, PAGE_WEEKS) : weeks);
  const [focused, setFocused] = useState(last);
  const stop = Math.min(Math.max(focused, start), last);

  const text = (i) => {
    const day = fullDay(lang, addDays(from, i));
    const count = days?.counts[i] ?? 0;
    return `${day}${i === last ? ` (${t("today.dash.days.today")})` : ""}: ${count ? t("today.dash.days.activity", { count }) : t("today.dash.days.activity_zero")}`;
  };

  const onKeyDown = (event) => {
    const move = MOVES[event.key];
    if (!move) return;
    event.preventDefault();
    const [x, y] = move;
    const next = calendar ? stop + x + 7 * y : stop + 7 * x + y;
    if (next < start || next > last) return;
    setFocused(next);
    grid.current?.querySelector(`[data-day="${next}"]`)?.focus();
  };

  const practised = days ? days.counts.filter((count) => count > 0).length : 0;

  return (
    <Card labelledBy={titleId} card="days">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id={titleId} ref={titleRef} tabIndex={-1} className="m-0 text-h4 text-fg focus:outline-hidden">{t("today.dash.days.title")}</h2>
        {days && <span className="text-small text-fg-2">{t("today.dash.days.weeks", { count: weeks })}</span>}
      </div>
      {calendar && (
        <div aria-hidden="true" className="mt-4 grid grid-cols-7 gap-1.5 text-center text-caption text-fg-3">
          {weekdayInitials(lang).map((letter, i) => <span key={i}>{letter}</span>)}
        </div>
      )}
      <div
        ref={grid}
        role="group"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
        onPointerLeave={() => setNear(null)}
        className={cx("grid", calendar ? "mt-1.5 grid-cols-7 gap-1.5" : "mt-4 grid-flow-col grid-rows-7 gap-1")}
        style={calendar ? undefined : { gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: slots }, (_, i) => {
          if (i < start || i > last) return <span key={i} className={cx("day-none", calendar && i > last && "day-ahead")} />;
          return (
            <button
              key={i}
              type="button"
              data-day={i}
              data-step={step(days?.counts[i] ?? 0)}
              aria-label={text(i)}
              aria-current={i === last ? "date" : undefined}
              tabIndex={i === stop ? 0 : -1}
              onPointerEnter={() => setNear(i)}
              onFocus={() => {
                setFocused(i);
                setNear(i);
              }}
              onBlur={() => setNear(null)}
              onClick={() => setNear(i)}
              className={cx("day-square", GLASS_FOCUS)}
            />
          );
        })}
      </div>
      {!calendar && <Months lang={lang} from={from} weeks={weeks} />}
      {/* One quiet line: what the squares mean, or the day pointed at. */}
      <div className="mt-3 min-h-5 text-caption text-fg-2">
        {near !== null ? (
          <p aria-hidden="true" className="m-0 first-letter:uppercase">{text(near)}</p>
        ) : days ? (
          <p aria-hidden="true" className="m-0 flex flex-wrap items-center gap-1.5">
            {t("today.dash.days.less")}
            {[0, 1, 2, 3, 4].map((s) => <span key={s} data-step={s} className="day-square size-2.5 rounded-[3px]" />)}
            {t("today.dash.days.more")}
          </p>
        ) : (
          <p className="m-0">{t("today.dash.days.first")}</p>
        )}
      </div>
      {days && <Runs current={days.current} best={days.best} />}
      {days && <p className="sr-only">{t("today.dash.days.practised", { count: practised })}</p>}
    </Card>
  );
}

// The month under the first week that begins in it.
function Months({ lang, from, weeks }) {
  const month = (i) => addDays(from, 7 * i).slice(0, 7);
  return (
    <div aria-hidden="true" className="mt-1.5 grid text-caption text-fg-3" style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` }}>
      {Array.from({ length: weeks }, (_, i) => {
        const named = i === 0 ? weeks > 2 && month(0) === month(2) : month(i) !== month(i - 1) && i < weeks - 1;
        return <span key={i} className="whitespace-nowrap">{named ? monthName(lang, addDays(from, 7 * i)) : ""}</span>;
      })}
    </div>
  );
}

function Runs({ current, best }) {
  const { t } = useTranslation();
  return (
    <div className="mt-auto flex flex-wrap items-end gap-x-8 gap-y-2 pt-5 text-small text-fg-2">
      {current > 0 ? (
        <>
          <Run count={current} label={t("today.dash.days.row", { count: current })} />
          {best > current && <Run count={best} label={t("today.dash.days.best")} />}
        </>
      ) : (
        best > 0 && <Run count={best} label={t("today.dash.days.bestRun", { count: best })} />
      )}
    </div>
  );
}

const Run = ({ count, label }) => (
  <p className="m-0">
    <span className="block text-[2.25rem] font-semibold leading-none tracking-[-0.02em] text-fg">{count}</span>{" "}
    <span className="mt-1.5 block">{label}</span>
  </p>
);

export default Days;
