import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useTween } from "../../../hooks/useTween";
import { rem, useWidth } from "../../../hooks/useWidth";
import { dayMonth, daysBetween } from "../../../lib/dayText";
import { lastShown, remember } from "../../../lib/lastShown";
import { pathLayout } from "../../../lib/pathLayout";
import { cx } from "../../ui";

/*
 * The learner's path: a line across the sky, straight on it and in no box,
 * from the first day of practice to the goal. Time runs from left to right and
 * practice draws the line: weeks with practice are solid, weeks without thin
 * and pale (days in the first two months), and what is still to come is
 * dotted. A filled circle is a level the exam tests confirmed; the level the
 * learner gave at the start and the goal are open circles.
 *
 * `path` is GET /core/home/'s, null before the first practice; the goal then
 * comes from `goal`, and `today` is the day. The drawing is hidden from screen
 * readers: its labels are a list in the order of time, with one sentence on
 * how much of the path was practised. A phone shows the levels only; the list
 * still has every moment. `opening` draws the line once, up to today.
 *
 * It lies on the sky, so its text is in the on-sky roles only: fg, link-sky.
 */
const SETTINGS = "/settings/profile";
const NARROW_BELOW = 640;
// Below this (a phone with its text twice as large) the labels stand under the line.
const BARE_BELOW = 280;
const HEIGHT = { wide: 256, narrow: 192 };
const FALLBACK_WIDTH = 1104;
const DRAW_MS = 1000;
const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];
const MOMENTS = new Set(["level", "first_full_writing", "best_run"]);
const rank = (level) => LEVELS.indexOf(level);

const LINK =
  "rounded-sm text-link-sky underline underline-offset-4 decoration-1 focus-visible:outline-hidden " +
  "focus-visible:ring-2 focus-visible:ring-accent";

const big = (text) => ({ text, size: 22, height: 28, strong: true });
const bigNarrow = (text) => ({ text, size: 16, height: 22, strong: true });
const plain = (text, over) => ({ text, size: 14, height: 20, ...over });

// What the exam tests show now, one skill, in the report's words: the highest
// level, or how much was practised when no test says anything yet.
function standing(t, path) {
  if (!path) return t("today.dash.path.first");
  const best = path.status.reduce((top, s) => (!top || rank(s.level) > rank(top.level) ? s : top), null);
  if (best) {
    const key = best.confirmed ? "confirmed" : rank(best.level) >= rank(path.goal.level) ? "already" : "shows";
    return t(`today.dash.path.${key}`, { skill: t(`today.dash.skill.${best.skill}`), level: best.level });
  }
  if (path.unit === "day") return t("today.dash.path.day", { count: daysBetween(path.start.date, path.today) + 1 });
  return t("today.dash.path.weeks", { count: path.active.length });
}

function goalWords(t, lang, goal, today, given) {
  const dated = goal.date && !goal.date_passed;
  const title = goal.reached
    ? t("today.dash.path.reached")
    : dated
      ? t("today.dash.path.tcf", { date: dayMonth(lang, goal.date, { today }) })
      : t("today.dash.path.goal");
  // The learner says they are there already: the exam tests are to confirm it.
  const confirm = !goal.reached && Boolean(given) && rank(given) >= rank(goal.level);
  const link = goal.reached ? "newGoal" : dated ? "change" : goal.date_passed ? "nextDate" : confirm ? "change" : "addDate";
  return {
    title: confirm && !dated ? t("today.dash.path.confirmGoal", { level: goal.level }) : title,
    dated: Boolean(dated) && !goal.reached,
    confirm: confirm ? t("today.dash.path.confirm", { level: goal.level }) : null,
    nclc: goal.nclc ? t(`today.dash.path.${confirm && dated ? "nclcConfirm" : "nclc"}`, { nclc: goal.nclc }) : null,
    link: t(`today.dash.path.${link}`),
  };
}

function momentWords(t, moment) {
  if (moment.kind === "level") {
    return t("today.dash.path.level", { skill: t(`today.dash.skill.${moment.skill}`), level: moment.level });
  }
  return moment.kind === "best_run"
    ? t("today.dash.path.run", { count: moment.days })
    : t("today.dash.path.firstWriting");
}

// What the page writes at each mark (`linesOf`), and the words around the line.
function labelsOf(t, lang, { path, goal, day, narrow }) {
  const words = goalWords(t, lang, goal, day, path?.start.level);
  const now = standing(t, path);

  const date = (iso) => dayMonth(lang, iso, { today: day, short: narrow });
  const linesOf = (mark) => {
    switch (mark.kind) {
      case "start":
        return [plain(t("today.dash.path.start"), { strong: true }), plain(date(mark.date))];
      case "today":
        return narrow ? [bigNarrow(t("today.dash.path.today"))] : [big(t("today.dash.path.today")), plain(now)];
      case "goal":
        if (narrow) {
          return words.dated
            ? [plain(t("today.dash.path.tcfShort"), { strong: true }), plain(date(goal.date))]
            : words.confirm
              ? [plain(t("today.dash.path.goal"), { strong: true }), plain(words.confirm)]
              : [plain(words.title, { strong: true })];
        }
        return [
          plain(words.title, { strong: true }),
          ...(words.nclc || (words.dated && words.confirm) ? [plain(words.nclc ?? words.confirm)] : []),
          plain(words.link, { link: true, height: 24 }),
        ];
      default:
        return narrow
          ? [plain(t(`today.dash.skill.${mark.skill}`), { strong: true }), plain(date(mark.date))]
          : [plain(momentWords(t, mark), { strong: true }), plain(date(mark.date))];
    }
  };
  return { words, now, date, linesOf };
}

const pathHeight = (width) => (width < NARROW_BELOW ? HEIGHT.narrow : HEIGHT.wide);

/** The room the path takes in a column of `width`, kept while its data loads. */
export function PathRoom({ width }) {
  return (
    <div>
      <div style={{ height: rem(pathHeight(width)) }} />
      {width < NARROW_BELOW && <div className="mt-1 text-small">{"\u00a0"}<br /><span className="inline-block py-1">{"\u00a0"}</span></div>}
    </div>
  );
}

export function Path({ path, today, goal: givenGoal, opening = false }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;
  const titleId = useId();
  const clipId = useId();
  const box = useRef(null);
  const width = useWidth(box, FALLBACK_WIDTH);
  const narrow = width < NARROW_BELOW;
  const bare = width < BARE_BELOW;
  const goal = path?.goal ?? givenGoal;
  const day = path?.today ?? today;
  const { words, now, date, linesOf } = useMemo(() => labelsOf(t, lang, { path, goal, day, narrow }), [t, lang, path, goal, day, narrow]);

  // The line is drawn piece by piece: once a day from its start, else from the
  // piece this tab showed last, so today's session adds its own.
  const count = path?.active.length ?? 0;
  const [from] = useState(() => (opening ? [0] : lastShown("path")));
  const [drawn] = useTween([count], { from, duration: DRAW_MS });
  useEffect(() => remember("path", [count]), [count]);

  // Kept while the line is drawn: a frame moves the drawing, never the places.
  const layout = useMemo(
    () => (width > 0 ? pathLayout(path, { width, narrow, bare, today: day, goal, textOf: linesOf }) : null),
    [path, width, narrow, bare, day, goal, linesOf],
  );
  const height = layout?.height ?? pathHeight(width);

  return (
    <section aria-labelledby={titleId} className="min-w-0">
      <h2 id={titleId} className="sr-only">{t("today.dash.path.title")}</h2>
      <div ref={box} className="relative" style={bare ? { paddingTop: rem(height) } : { height: rem(height) }}>
        {layout && <Drawing layout={layout} drawn={drawn} count={count} opening={from?.[0] === 0} clipId={clipId} goal={goal} />}
        {layout && (
          <ol role="list" className="m-0 list-none p-0">
            {inOrder(layout).map(({ mark, label }) => (
              <li
                key={`${mark.kind}-${mark.date ?? ""}-${mark.skill ?? ""}`}
                className={label ? "absolute whitespace-nowrap text-fg" : bare ? "mb-2 text-fg" : "sr-only"}
                style={label ? placeOf(label, layout.width) : undefined}
              >
                {mark.kind === "start" && mark.level && <span className="sr-only">{t("today.dash.path.startLevel", { level: mark.level })}</span>}
                {mark.kind === "goal" && <span className="sr-only">{t("today.dash.path.goalLevel", { level: mark.level })}</span>}
                {label || (bare && !MOMENTS.has(mark.kind)) ? <Lines lines={label?.lines ?? linesOf(mark)} /> : `${momentWords(t, mark)}, ${date(mark.date)}`}
                {/* A phone's label is short; its whole meaning is still read out. */}
                {label && narrow && mark.kind === "level" && <span className="sr-only">{momentWords(t, mark)}</span>}
              </li>
            ))}
          </ol>
        )}
      </div>
      {goal.reached && <p className="m-0 mt-1 text-small text-fg">{t("today.dash.path.reachedText", { level: goal.level })}</p>}
      {narrow && (
        <div className="mt-1 text-small text-fg">
          <p className="m-0">{now}</p>
          <Link to={SETTINGS} className={cx(LINK, "inline-block py-1")}>{words.link}</Link>
        </div>
      )}
      {path && <p className="sr-only">{practised(t, lang, path)}</p>}
    </section>
  );
}

function practised(t, lang, path) {
  const days = daysBetween(path.start.date, path.today) + 1;
  // The weeks of the calendar the path touches, as the line counts them.
  const monday = (new Date(`${path.start.date}T00:00:00Z`).getUTCDay() + 6) % 7;
  const total = path.unit === "week" ? Math.ceil((days + monday) / 7) : days;
  return t(`today.dash.path.${path.unit === "week" ? "weeksDone" : "daysDone"}`, {
    count: path.active.length,
    total,
    date: dayMonth(lang, path.start.date, { today: path.today }),
  });
}

// The marks with their labels, and the moments left out of the drawing, all in
// the order of time.
function inOrder(layout) {
  const shown = layout.marks.map((mark, i) => ({ mark, label: layout.labels[i], x: mark.x }));
  const hidden = layout.dropped.map((mark) => ({ mark, label: null, x: layout.x(mark.date) }));
  return [...shown, ...hidden].sort((a, b) => a.x - b.x);
}

// Held at the edge it is aligned to, so a letter wider than estimated never
// moves a label away from its mark.
function placeOf({ box, align }, width) {
  const top = rem(box.top);
  if (align === "end") return { top, right: rem(width - box.left - box.width), textAlign: "right" };
  if (align === "middle") {
    return { top, left: rem(box.left), width: rem(box.width), textAlign: "center" };
  }
  return { top, left: rem(box.left) };
}

function Lines({ lines }) {
  return lines.map((line, i) => (
    <span
      key={i}
      className={cx("block", line.strong && "font-semibold", line.size > 20 && "tracking-[-0.01em]")}
      style={{ fontSize: rem(line.size), lineHeight: rem(line.height) }}
    >
      {line.link ? <Link to={SETTINGS} className={LINK}>{line.text}</Link> : line.text}
    </span>
  ));
}

function Drawing({ layout, drawn, count, opening, clipId, goal }) {
  const { width, height, segments, marks, curve, y, lastPiece } = layout;
  const today = marks.find((m) => m.kind === "today");
  const end = marks.find((m) => m.kind === "goal");
  const from = segments[0]?.from ?? today.x;
  const ahead = curve(today.x + today.r + 18, end.x - end.r - 9);
  // Opening draws the whole past; later only today's own piece is added.
  const origin = opening ? from : lastPiece;
  const share = opening ? drawn / (count || 1) : 1 - (count - drawn);
  const tip = drawn >= count ? today.x : origin + (today.x - origin) * Math.max(0, share);

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className="path-drawing pointer-events-none absolute left-0 top-0 w-full overflow-visible"
      style={{ height: rem(height) }}
      viewBox={`0 0 ${width} ${height}`}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x={-20} y={-20} width={tip + 20} height={height + 40} />
        </clipPath>
      </defs>
      {["path-ahead-edge", "path-ahead"].map((name) => <path key={name} className={name} d={ahead} />)}
      {segments.length > 0 &&
        ["path-rest-edge", "path-rest"].map((name) => <path key={name} className={name} d={curve(from, today.x)} />)}
      <g clipPath={`url(#${clipId})`}>
        {segments.filter((s) => s.active).map((s) => (
          <path key={s.from} className="path-solid" d={curve(s.from, s.to)} />
        ))}
      </g>
      {marks.map((mark) => {
        if (mark.kind === "today") return null;
        const level = mark.level;
        const filled = mark.kind === "level" || (mark.kind === "goal" && goal.reached);
        return (
          <g key={`${mark.kind}-${mark.x}`}>
            <circle className={filled ? "path-mark-filled" : "path-mark-open"} cx={mark.x} cy={mark.y} r={mark.r - (filled ? 0 : 1.25)} />
            {level && (
              <text className={filled ? "path-level-filled" : "path-level-open"} x={mark.x} y={mark.y} fontSize={mark.r > 22 ? 17 : mark.r > 18 ? 15 : mark.r > 12 ? 13 : 11}>
                {level}
              </text>
            )}
          </g>
        );
      })}
      <circle className="path-halo" cx={tip} cy={y(tip)} r={today.r + 10} />
      <circle className="path-now" cx={tip} cy={y(tip)} r={today.r} />
    </svg>
  );
}

export default Path;
