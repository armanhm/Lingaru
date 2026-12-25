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

// The least room between the centres of two marks, on a wide page and on a phone.
export const MARK_GAP = 56;
export const MARK_GAP_NARROW = 40;

const SIZES = {
  wide: { gap: MARK_GAP, height: 256, base: 168, rise: 94, today: 11, dot: 7, level: 21, end: 25, past: 150, future: 120 },
  narrow: { gap: MARK_GAP_NARROW, height: 192, base: 124, rise: 60, today: 9, dot: 6, level: 17, end: 20, past: 92, future: 72 },
  // Too little room for labels: the marks alone.
  bare: { gap: 26, height: 84, base: 62, rise: 38, today: 7, dot: 5, level: 12, end: 16, past: 52, future: 36 },
};
const TODAY_SHARE = 0.4;
// The halo around today, and the shortest piece of line that can be seen.
const HALO = 11;
const MIN_PIECE = 6;
const LABEL_GAP = 8;
// How much farther from its mark a label may stand to be clear of the others,
// and how far a level may move for the labels' sake: near first.
const LABEL_STEPS = [0, 12, 24, 40, 54];
const LEVEL_MOVES = [0, -16, 16, -32, 32, -48, 48, -72, 72, -100, 100, -140, 140, -200, 200];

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
 * the moments left out for want of room (`dropped`). A level that would touch
 * another mark stands at the nearest free place; its `date` stays its own.
 * `bare` is for a page too small for labels: the marks alone, the levels only.
 */
export function pathLayout(path, { width, narrow = false, bare = false, today = path?.today, goal = path?.goal, textOf, measure = estimate }) {
  const size = bare ? SIZES.bare : narrow ? SIZES.narrow : SIZES.wide;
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

  // The moments at their places, or null when there is no room for them all.
  // The others stand at their date or not at all; the levels between them move
  // to the nearest place that keeps every mark apart and in the order of time.
  const inPlace = (chosen, move = 0) => {
    const at = (moment) => x(moment.date) + (moment.kind === "level" ? move : 0);
    const sorted = chosen.map((moment, i) => ({ moment, i, at: at(moment) })).sort((a, b) => a.at - b.at || a.i - b.i);
    const spots = sorted.map((s) => s.at);
    let low = startX + size.gap;
    sorted.forEach((s, i) => {
      spots[i] = Math.max(spots[i], low);
      low = spots[i] + size.gap;
    });
    let high = todayX - size.gap;
    for (let i = sorted.length - 1; i >= 0; i -= 1) {
      spots[i] = Math.min(spots[i], high);
      high = spots[i] - size.gap;
    }
    if (sorted.length > 0 && spots[0] < startX + size.gap - 0.01) return null;
    if (sorted.some((s, i) => s.moment.kind !== "level" && Math.abs(spots[i] - s.at) > 0.01)) return null;
    return sorted.map((s, i) => place(s.moment, spots[i]));
  };

  const measured = (mark) => {
    const lines = textOf(mark);
    return {
      lines,
      width: Math.ceil(Math.max(...lines.map(measure))),
      height: lines.reduce((sum, line) => sum + line.height, 0),
    };
  };

  // Where a label may stand, best first: under its mark or over it, then the
  // same places a little farther from it.
  const boxesFor = (mark, block) => {
    const r = mark.r + (mark.kind === "today" ? HALO : 0);
    const lefts = {
      start: mark.x - mark.r,
      middle: mark.x - block.width / 2,
      end: mark.x + mark.r - block.width,
    };
    const order = {
      start: ["below-start", "above-start"],
      goal: ["below-end", "above-end"],
      today: ["below-start", "below-middle", "below-end", "above-middle", "above-end", "above-start"],
      level: ["below-middle", "above-middle", "above-end", "above-start", "below-end", "below-start"],
      first_full_writing: ["above-middle", "below-middle", "above-end", "above-start", "below-end", "below-start"],
      best_run: ["above-middle", "above-end", "above-start", "below-middle", "below-end", "below-start"],
    }[mark.kind];
    // The start keeps the room under it, unless every other way is worse.
    const weight = mark.kind === "start" ? 4 : 1;
    const seen = new Set();
    return LABEL_STEPS.flatMap((step, far) =>
      order.map((name, i) => {
        const [side, align] = name.split("-");
        const left = clamp(lefts[align], 0, Math.max(0, width - block.width));
        const top =
          side === "below"
            ? Math.max(mark.y + r, y(left)) + LABEL_GAP + step
            : Math.min(mark.y - r, y(left + block.width)) - LABEL_GAP - step - block.height;
        return { side, align, rank: i * weight + far * 6, box: { left, top, width: block.width, height: block.height } };
      }),
    ).filter(({ side, box }) => {
      // Near an edge two alignments are the same place.
      const key = `${side} ${box.left.toFixed(1)} ${box.top.toFixed(1)}`;
      return !seen.has(key) && seen.add(key);
    });
  };

  const circlesOf = (marks, but) => marks.filter((m) => m !== but).map(circleBox);
  // The spots of a label that stay on the page and clear of the other marks.
  const spotsFor = (mark, circles) => {
    const block = measured(mark);
    const spots = boxesFor(mark, block).map((spot) => ({ kind: mark.kind, lines: block.lines, ...spot }));
    const free = spots.filter(
      ({ box }) => box.top >= 0 && box.top + box.height <= height && !circles.some((c) => overlap(box, c)),
    );
    return { spots, free };
  };
  const clear = (label, others) => !others.some((other) => overlap(label.box, other.box, 10));

  // One spot for each label, all clear of each other, as good together as can
  // be; null when there are none. `options` holds each label's spots, best first.
  const choose = (options) => {
    if (options.some((spots) => spots.length === 0)) return null;
    let best = null;
    const next = (i, rank, chosen) => {
      if (i === options.length) {
        best = { rank, chosen };
        return;
      }
      for (const spot of options[i]) {
        if (best && rank + spot.rank >= best.rank) return;
        if (clear(spot, chosen)) next(i + 1, rank + spot.rank, [...chosen, spot]);
      }
    };
    next(0, 0, []);
    return best?.chosen ?? null;
  };
  const freeSpots = (marks) => marks.map((mark) => spotsFor(mark, circlesOf(marks, mark)));

  // The levels come first, then the other moments, each most important first.
  // They are set together with the labels; when they do not all fit, the last
  // one is left out and the rest tried again.
  const moments = [...(path?.moments ?? [])].sort((a, b) => (a.kind === "level" ? 0 : 1) - (b.kind === "level" ? 0 : 1));
  const wanted = [];
  for (const moment of moments) {
    const isLevel = moment.kind === "level";
    if (!isLevel && (narrow || bare)) continue;
    const next = [...wanted, { ...moment, r: isLevel ? size.level : size.dot }];
    if (inPlace(next)) wanted.push(next.at(-1));
  }
  const together = () => {
    for (const move of wanted.some((m) => m.kind === "level") ? LEVEL_MOVES : [0]) {
      const moved = inPlace(wanted, move);
      if (!moved) continue;
      const marks = [...fixed, ...moved];
      if (bare) return marks.map((mark) => ({ mark, label: null }));
      const labels = choose(freeSpots(marks).map((o) => o.free));
      if (labels) return marks.map((mark, i) => ({ mark, label: labels[i] }));
    }
    return null;
  };
  let placed = together();
  while (!placed && wanted.length > 0) {
    wanted.pop();
    placed = together();
  }
  placed ??= fixed.map((mark, i) => {
    const { free, spots } = freeSpots(fixed)[i];
    return { mark, label: free[0] ?? spots[0] };
  });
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
