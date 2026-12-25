/*
 * Where everything on the learner's path stands. Pure, so every history can be
 * checked without a screen.
 *
 * The path runs from left to right in time: the first day of practice, today,
 * the goal. Its height is no score: the same gentle rise for every learner.
 * With an exam date the goal stands at that date; without one, or once it has
 * passed, today stands at two fifths. Places are kept apart, so neither a
 * first day nor an exam tomorrow puts two marks on each other.
 */

// The least room between the centres of two marks.
export const MARK_GAP = 56;

const SIZES = {
  wide: { height: 256, base: 168, rise: 94, today: 11, dot: 7, level: 21, end: 25, past: 150, future: 120 },
  narrow: { height: 192, base: 124, rise: 60, today: 9, dot: 6, level: 17, end: 20, past: 80, future: 72 },
};
const TODAY_SHARE = 0.4;
// The halo around today, and the shortest piece of line that can be seen.
const HALO = 11;
const MIN_PIECE = 6;
const LABEL_GAP = 8;

const DAY_MS = 86_400_000;
const dayNumber = (iso) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
const clamp = (v, low, high) => Math.min(Math.max(v, low), high);

// A little wide on purpose: the page's face is about 0.52 of its size per letter.
const estimate = (line) => line.text.length * line.size * (line.strong ? 0.58 : 0.55);

// Between a straight line and a full ease, so the ends lie down a little.
const lift = (u) => 0.4 * u + 0.6 * (3 * u * u - 2 * u * u * u);
const slope = (u) => 0.4 + 3.6 * (u - u * u);

function overlap(a, b, room = 0) {
  return (
    a.left < b.left + b.width + room &&
    b.left < a.left + a.width + room &&
    a.top < b.top + b.height + room &&
    b.top < a.top + a.height + room
  );
}

const circleBox = (m) => {
  const r = m.r + (m.kind === "today" ? HALO : 0);
  return { left: m.x - r, top: m.y - r, width: 2 * r, height: 2 * r };
};

// The pieces of the past, solid or pale, from `from` to `to`: one for each run
// of days or weeks alike.
function pieces(path, x, from, to) {
  const step = path.unit === "week" ? 7 : 1;
  const active = new Set(path.active.map(dayNumber));
  const first = dayNumber(path.start.date);
  const monday = first - ((first + 3) % 7); // 1 January 1970 was a Thursday
  const last = dayNumber(path.today);
  const out = [];
  let lastPiece = from;
  for (let slot = step === 7 ? monday : first; slot <= last; slot += step) {
    const piece = { from: Math.max(x(slot), from), to: Math.min(x(slot + step), to), active: active.has(slot) };
    lastPiece = piece.from;
    const before = out.at(-1);
    if (before && before.active === piece.active) before.to = piece.to;
    else out.push(piece);
  }
  if (out.length) out.at(-1).to = to;
  // A single week in a long past is widened into the pale line around it.
  out.forEach((piece, i) => {
    const missing = MIN_PIECE - (piece.to - piece.from);
    if (!piece.active || missing <= 0) return;
    const [before, after] = [out[i - 1], out[i + 1]];
    if (after && after.to - after.from > missing) after.from = piece.to += missing;
    else if (before && before.to - before.from > missing) before.to = piece.from -= missing;
  });
  return { segments: out, lastPiece: Math.min(lastPiece, to - MIN_PIECE) };
}

/**
 * `path` as GET /core/home/ gives it; null before the first practice, then with
 * `today` and `goal` beside it. `textOf(mark)` gives the lines of a mark's
 * label ({ text, size, height, strong }), `measure(line)` their width.
 *
 * Returns the `height`, `x(date)` and `y(x)`, `curve(from, to)` as an SVG path,
 * the `segments` of the past, where today's own piece begins (`lastPiece`),
 * the `marks` in the order of time with the `labels` in the same order, and
 * the moments left out for want of room (`dropped`).
 */
export function pathLayout(path, { width, narrow = false, today = path?.today, goal = path?.goal, textOf, measure = estimate }) {
  const size = narrow ? SIZES.narrow : SIZES.wide;
  const { height } = size;
  const y = (x) => size.base - size.rise * lift(x / width);
  const now = dayNumber(today);

  const startMark = path && { kind: "start", level: path.start.level, date: path.start.date, r: path.start.level ? size.level : size.dot };
  const firstR = startMark ? Math.max(startMark.r, size.dot) : size.today + HALO;
  const startX = firstR + 2;
  const goalX = width - size.end - 2;

  let todayX = startX;
  if (path) {
    const began = dayNumber(path.start.date);
    const dated = goal.date && !goal.date_passed && dayNumber(goal.date) >= now;
    const share = dated ? (now + 1 - began) / (dayNumber(goal.date) + 1 - began) : TODAY_SHARE;
    todayX = clamp(startX + share * (goalX - startX), startX + size.past, goalX - size.future);
  }

  // The past is drawn from the edge of the first mark, so its first days show.
  const lineX = path ? startX + startMark.r : startX;
  const began = path ? dayNumber(path.start.date) : now;
  const slotX = (n) => lineX + ((n - began) / (now + 1 - began)) * (todayX - lineX);
  const x = (iso) => slotX(dayNumber(iso));
  const { segments, lastPiece } = path ? pieces(path, slotX, lineX, todayX) : { segments: [], lastPiece: startX };

  const place = (mark, px) => ({ ...mark, x: px, y: y(px) });
  const goalMark = place({ kind: "goal", level: goal.level, r: size.end }, goalX);
  const todayMark = place({ kind: "today", r: size.today }, todayX);
  const fixed = [goalMark, todayMark, ...(startMark ? [place(startMark, startX)] : [])];

  const measured = (mark) => {
    const lines = textOf(mark);
    return {
      lines,
      width: Math.ceil(Math.max(...lines.map(measure))),
      height: lines.reduce((sum, line) => sum + line.height, 0),
    };
  };

  // Where a label may stand, best first: under its mark, or over it (the goal's
  // also lower down, clear of a today close beside it).
  const boxesFor = (mark, block) => {
    const r = mark.r + (mark.kind === "today" ? HALO : 0);
    const lefts = {
      start: mark.x - mark.r,
      middle: mark.x - block.width / 2,
      end: mark.x + mark.r - block.width,
    };
    const order = {
      start: ["below-start", "above-start"],
      goal: ["below-end", "lower-end", "above-end"],
      today: ["below-start", "below-middle", "below-end", "above-middle", "above-end", "above-start"],
      level: ["below-middle", "above-middle", "above-end", "above-start", "below-end", "below-start"],
      first_full_writing: ["above-middle", "below-middle", "above-end", "above-start", "below-end", "below-start"],
      best_run: ["above-middle", "above-end", "above-start", "below-middle", "below-end", "below-start"],
    }[mark.kind];
    return order.map((name) => {
      const [side, align] = name.split("-");
      const left = clamp(lefts[align], 0, Math.max(0, width - block.width));
      const top =
        side !== "above"
          ? Math.max(mark.y + r, y(left)) + LABEL_GAP * (side === "lower" ? 4 : 1)
          : Math.min(mark.y - r, y(left + block.width)) - LABEL_GAP - block.height;
      return { side, align, box: { left, top, width: block.width, height: block.height } };
    });
  };

  const placed = []; // { mark, label }
  const circlesOf = (marks, but) => marks.filter((m) => m !== but).map(circleBox);
  // The spots of a label that stay on the page and clear of the other marks.
  const spotsFor = (mark, circles) => {
    const block = measured(mark);
    const spots = boxesFor(mark, block).map((spot, rank) => ({ kind: mark.kind, lines: block.lines, rank, ...spot }));
    const free = spots.filter(
      ({ box }) => box.top >= 0 && box.top + box.height <= height && !circles.some((c) => overlap(box, c)),
    );
    return { spots, free };
  };
  const clear = (label, others) => !others.some((other) => overlap(label.box, other.box, 10));

  // The start, today and the goal always have their label: the best three
  // spots that go together.
  const choose = (left, chosen) => {
    if (left.length === 0) return { rank: 0, chosen };
    let best = null;
    for (const spot of left[0]) {
      if (!clear(spot, chosen)) continue;
      const rest = choose(left.slice(1), [...chosen, spot]);
      if (rest && (!best || rest.rank + spot.rank < best.rank)) best = { rank: rest.rank + spot.rank, chosen: rest.chosen };
    }
    return best;
  };
  const options = fixed.map((mark) => spotsFor(mark, circlesOf(fixed, mark)));
  const together = choose(options.map((o) => o.free), [])?.chosen ?? options.map((o) => o.free[0] ?? o.spots[0]);
  fixed.forEach((mark, i) => placed.push({ mark, label: together[i] }));

  // The moments come with the most important first. They are set together; when
  // they do not all fit, the last one is left out and the rest tried again.
  const wanted = [];
  for (const moment of path?.moments ?? []) {
    const level = moment.kind === "level";
    const mark = place({ ...moment, r: level ? size.level : size.dot }, x(moment.date));
    const apart = [...fixed, ...wanted].every((m) => Math.abs(m.x - mark.x) >= MARK_GAP);
    const covered = placed.some((p) => overlap(p.label.box, circleBox(mark), 4));
    if ((level || !narrow) && apart && !covered) wanted.push(mark);
  }
  for (; wanted.length > 0; wanted.pop()) {
    const marks = [...fixed, ...wanted];
    const spots = wanted.map((mark) => spotsFor(mark, circlesOf(marks, mark)).free);
    const fits = choose(spots, together);
    if (!fits) continue;
    fits.chosen.slice(together.length).forEach((label, i) => placed.push({ mark: wanted[i], label }));
    break;
  }
  const dropped = (path?.moments ?? []).filter((m) => !wanted.some((w) => w.kind === m.kind && w.date === m.date && w.skill === m.skill));
  placed.sort((a, b) => a.mark.x - b.mark.x);

  const curve = (from, to) => {
    const third = (to - from) / 3;
    const rise = (px) => -(size.rise / width) * slope(px / width);
    const at = (px, py) => `${px.toFixed(1)} ${py.toFixed(1)}`;
    return `M${at(from, y(from))}C${at(from + third, y(from) + rise(from) * third)} ${at(to - third, y(to) - rise(to) * third)} ${at(to, y(to))}`;
  };

  return { width, height, x, y, curve, segments, lastPiece, marks: placed.map((p) => p.mark), labels: placed.map((p) => p.label), dropped };
}
