import test from "node:test";
import assert from "node:assert/strict";
import { HISTORIES } from "../kit/fixtures/histories.js";
import { MARK_GAP, MARK_GAP_NARROW, pathLayout } from "./pathLayout.js";

const { none, threeDays, fiveMonths, quietYear } = HISTORIES;
const goalOn = (path, date, over = {}) => ({ ...path, goal: { ...path.goal, date, ...over } });

// What the page writes at each mark, at the lengths it has in each language.
const EN = {
  wide: {
    start: ["Your start", "21 September 2025"],
    today: ["You, today", "Listening already shows B2, to confirm"],
    goal: ["Your TCF, 14 September", "NCLC 7", "Change your goal"],
    level: ["Listening: B1 confirmed", "2 November"],
    first_full_writing: ["First full writing test", "9 October"],
    best_run: ["14 days in a row", "1 December"],
  },
  narrow: { start: ["Your start", "21 Sep 2025"], today: ["You, today"], goal: ["Your goal", "confirm B1"], level: ["Structures", "2 Nov 2025"] },
};
const FR = {
  wide: {
    start: ["Ton départ", "21 septembre 2025"],
    today: ["Toi, aujourd'hui", "Compréhension écrite : déjà B2, à confirmer"],
    goal: ["Ton TCF, le 14 septembre", "NCLC 7", "Changer d'objectif"],
    level: ["Écriture : B1 confirmé", "2 novembre"],
    first_full_writing: ["Première épreuve écrite complète", "9 octobre"],
    best_run: ["14 jours de suite", "1er décembre"],
  },
  narrow: { start: ["Ton départ", "21 sept. 2025"], today: ["Toi, aujourd'hui"], goal: ["Ton objectif", "confirmer B1"], level: ["Structures", "2 nov. 2025"] },
};
const text = (words, narrow) => (mark) =>
  words[narrow ? "narrow" : "wide"][mark.kind].map((line, i) => ({
    text: line,
    strong: i === 0,
    size: mark.kind === "today" && i === 0 ? (narrow ? 16 : 22) : 14,
    height: mark.kind === "today" && i === 0 ? (narrow ? 22 : 28) : 20,
  }));

const cases = {
  "no practice yet": { path: null, today: "2026-12-24", goal: { level: "B2", date: null } },
  "no practice yet, exam soon": { path: null, today: "2026-12-24", goal: { level: "B2", date: "2026-12-27" } },
  "three days": { path: threeDays.path },
  "first day": { path: { ...threeDays.path, start: { date: "2026-12-24", level: "A2" }, active: ["2026-12-24"] } },
  "first day, exam tomorrow": {
    path: goalOn({ ...threeDays.path, start: { date: "2026-12-24", level: "A2" }, active: ["2026-12-24"] }, "2026-12-25"),
  },
  "five months": { path: fiveMonths.path },
  "exam tomorrow": { path: goalOn(fiveMonths.path, "2026-12-25") },
  "exam today": { path: goalOn(fiveMonths.path, "2026-12-24") },
  "exam past": { path: goalOn(fiveMonths.path, "2026-12-10", { date_passed: true }) },
  "goal reached": { path: goalOn(fiveMonths.path, null, { reached: true }) },
  "a quiet year": { path: quietYear.path },
  "a quiet year, exam far away": { path: goalOn(quietYear.path, "2028-06-01") },
};
const sizes = { wide: { width: 1100, narrow: false }, laptop: { width: 720, narrow: false }, phone: { width: 358, narrow: true }, small: { width: 288, narrow: true } };

const gapOf = (narrow) => (narrow ? MARK_GAP_NARROW : MARK_GAP) - 0.01;
const overlaps = (a, b) =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

for (const [name, given] of Object.entries(cases)) {
  for (const [size, box] of Object.entries(sizes)) {
    for (const [lang, words] of Object.entries({ en: EN, fr: FR })) {
      test(`${name}, ${size}, ${lang}: nothing overlaps or leaves the page`, () => {
        const layout = pathLayout(given.path, { ...box, ...given, textOf: text(words, box.narrow) });
        const { marks, labels, height } = layout;
        const kinds = marks.map((m) => m.kind);
        assert.ok(kinds.includes("today") && kinds.includes("goal"));
        assert.equal(kinds.includes("start"), given.path !== null);
        for (let i = 1; i < marks.length; i += 1) {
          assert.ok(marks[i].x - marks[i - 1].x >= gapOf(box.narrow), `${kinds[i - 1]} and ${kinds[i]} are apart`);
        }
        for (const m of marks) {
          assert.ok(m.x - m.r >= 0 && m.x + m.r <= box.width && m.y - m.r >= 0 && m.y + m.r <= height, m.kind);
        }
        assert.equal(labels.length, marks.length);
        labels.forEach((label, i) => {
          const { left, top, width, height: h } = label.box;
          assert.ok(left >= 0 && left + width <= box.width, `${label.kind} stays on the page: ${left} ${width}`);
          assert.ok(top >= 0 && top + h <= height, `${label.kind} stays in the height: ${top} ${h} of ${height}`);
          for (const other of labels.slice(i + 1)) assert.ok(!overlaps(label.box, other.box), `${label.kind} on ${other.kind}`);
          for (const m of marks) {
            assert.ok(!overlaps(label.box, { left: m.x - m.r, top: m.y - m.r, width: 2 * m.r, height: 2 * m.r }), `${label.kind} on the mark ${m.kind}`);
          }
          // Clear of the line above or below it.
          const [high, low] = [layout.y(left + width), layout.y(left)];
          assert.ok(top + h <= high || top >= low, `${label.kind} is on the line`);
        });
      });
    }
  }
}

const wide = (path, over) => pathLayout(path, { width: 1100, narrow: false, textOf: text(EN, false), ...over });
const at = (layout, kind) => layout.marks.find((m) => m.kind === kind);

test("without an exam date, or after it, today stands at two fifths", () => {
  for (const path of [threeDays.path, quietYear.path, goalOn(fiveMonths.path, "2026-12-10", { date_passed: true })]) {
    const layout = wide(path);
    const [start, today, goal] = [at(layout, "start").x, at(layout, "today").x, at(layout, "goal").x];
    assert.ok(Math.abs((today - start) / (goal - start) - 0.4) < 0.01);
  }
});

test("with an exam date, the goal is at that date: 156 of 236 days have gone", () => {
  const layout = wide(fiveMonths.path);
  const [start, today, goal] = [at(layout, "start").x, at(layout, "today").x, at(layout, "goal").x];
  assert.ok(Math.abs((today - start) / (goal - start) - 157 / 236) < 0.03);
});

test("the line is solid for the weeks with practice only, and joins from the start to today", () => {
  const layout = wide(quietYear.path);
  const solid = layout.segments.filter((s) => s.active);
  assert.equal(solid.length, 4);
  const past = at(layout, "today").x - at(layout, "start").x;
  assert.ok(solid.reduce((sum, s) => sum + s.to - s.from, 0) < past / 8);
  assert.equal(layout.segments.at(-1).to, at(layout, "today").x);
  layout.segments.slice(1).forEach((s, i) => assert.equal(s.from, layout.segments[i].to));
});

test("each day of the first weeks is its own piece, and today's session adds the last one", () => {
  const rest = wide({ ...threeDays.path, active: ["2026-12-22"] });
  assert.deepEqual(rest.segments.map((s) => s.active), [true, false]);
  const done = wide(threeDays.path);
  assert.deepEqual(done.segments.map((s) => s.active), [true]);
  assert.ok(done.lastPiece > at(done, "start").x && done.lastPiece < at(done, "today").x);
});

test("a week of practice can still be seen in the longest past on the smallest phone", () => {
  const long = { ...quietYear.path, start: { date: "2023-01-02", level: "B1" }, active: ["2024-05-06"] };
  const layout = pathLayout(long, { ...sizes.small, textOf: text(EN, true) });
  const solid = layout.segments.filter((s) => s.active);
  assert.equal(solid.length, 1);
  assert.ok(solid[0].to - solid[0].from >= 4);
});

test("the line rises gently, the same for every learner", () => {
  const a = wide(threeDays.path);
  const b = wide(quietYear.path);
  for (const x of [0, 200, 550, 900, 1100]) assert.equal(a.y(x), b.y(x));
  for (let x = 0; x < 1100; x += 50) assert.ok(a.y(x + 50) < a.y(x));
});

test("moments stand at their date, in the order of time", () => {
  const layout = wide(fiveMonths.path);
  assert.deepEqual(layout.marks.map((m) => m.kind), ["start", "first_full_writing", "level", "best_run", "today", "goal"]);
  assert.equal(at(layout, "level").x, layout.x("2026-11-02"));
  assert.deepEqual(layout.dropped, []);
});

test("without room the least important moment goes, and is told as dropped", () => {
  const near = { ...fiveMonths.path, moments: [...fiveMonths.path.moments, { kind: "best_run", date: "2026-11-04", days: 8 }] };
  const layout = wide(near);
  assert.equal(layout.marks.filter((m) => m.kind === "level").length, 1);
  assert.deepEqual(layout.dropped.map((m) => m.date), ["2026-11-04"]);
});

test("a phone keeps the levels only", () => {
  const layout = pathLayout(fiveMonths.path, { ...sizes.phone, textOf: text(EN, true) });
  assert.deepEqual(layout.marks.map((m) => m.kind), ["start", "level", "today", "goal"]);
  assert.deepEqual(layout.dropped.map((m) => m.kind), ["first_full_writing", "best_run"]);
});

test("before the first practice the path is all ahead", () => {
  const layout = pathLayout(none.path, { ...sizes.wide, today: "2026-12-24", goal: { level: "B2", date: null }, textOf: text(EN, false) });
  assert.deepEqual(layout.segments, []);
  assert.deepEqual(layout.marks.map((m) => m.kind), ["today", "goal"]);
});

// A confirmed level is what the learner worked for, so the newest one is always
// on the path, however short the path, late the test or small the screen.
const DAY = 86_400_000;
const TODAY = "2026-12-24";
const shifted = (days) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const level = (skill, ago) => ({ kind: "level", skill, level: "B1", date: shifted(-ago) });
const others = (length) => [
  { kind: "first_full_writing", date: shifted(-Math.floor(length / 2)) },
  { kind: "best_run", date: shifted(-Math.floor(length / 5)), days: 14 },
];
const pathOf = (length, exam, moments) => ({
  start: { date: shifted(-length), level: length % 2 ? "A2" : null },
  goal: { level: "B2", date: exam === null ? null : shifted(exam), date_passed: false, reached: false },
  today: TODAY,
  unit: length <= 60 ? "day" : "week",
  active: [],
  moments,
  status: [],
});
const WIDTHS = [288, 320, 358, 398, 480, 560, 639, 640, 688, 736, 860, 976, 1104];

function problems(layout, width, narrow) {
  const { marks, labels, height } = layout;
  const out = [];
  marks.forEach((m, i) => {
    if (i > 0 && m.x - marks[i - 1].x < gapOf(narrow)) out.push(`${marks[i - 1].kind} and ${m.kind} touch`);
  });
  labels.forEach((label, i) => {
    const { box } = label;
    if (box.left < 0 || box.left + box.width > width || box.top < 0 || box.top + box.height > height) out.push(`${label.kind} leaves the page`);
    for (const other of labels.slice(i + 1)) if (overlaps(box, other.box)) out.push(`${label.kind} on ${other.kind}`);
    for (const m of marks) {
      if (overlaps(box, { left: m.x - m.r, top: m.y - m.r, width: 2 * m.r, height: 2 * m.r })) out.push(`${label.kind} on the mark ${m.kind}`);
    }
  });
  return out;
}

for (const width of WIDTHS) {
  test(`${width} px: the newest confirmed level always shows, and nothing overlaps`, () => {
    const narrow = width < 640;
    const bad = [];
    for (const length of [0, 1, 2, 6, 14, 45, 60, 61, 120, 247, 365, 900]) {
      for (const share of [0, 0.03, 0.2, 0.5, 0.8, 0.97, 1]) {
        const ago = Math.round(length * share);
        for (const exam of [null, 0, 1, 3, 20, 90, 400]) {
          for (const more of [[], [level("listening", Math.min(length, ago + 1)), ...others(length)]]) {
            for (const words of [EN, FR]) {
              const path = pathOf(length, exam, [level("reading", ago), ...more]);
              const layout = pathLayout(path, { width, narrow, textOf: text(words, narrow) });
              const where = `${length} days, level ${ago} days ago, exam in ${exam}, ${more.length} more`;
              if (!layout.marks.some((m) => m.kind === "level" && m.skill === "reading")) bad.push(`${where}: no level`);
              for (const problem of problems(layout, width, narrow)) bad.push(`${where}: ${problem}`);
            }
          }
        }
      }
    }
    assert.deepEqual(bad.slice(0, 8), [], `${bad.length} problems`);
  });
}

test("a level too close to another mark is moved, never its date or the order in time", () => {
  for (const { width, narrow } of [{ width: 1104, narrow: false }, { width: 288, narrow: true }]) {
    const path = pathOf(300, 90, [level("reading", 1)]);
    const layout = pathLayout(path, { width, narrow, textOf: text(EN, narrow) });
    const kinds = layout.marks.map((m) => m.kind);
    assert.deepEqual(kinds, ["start", "level", "today", "goal"]);
    const mark = at(layout, "level");
    assert.equal(mark.date, shifted(-1));
    // As near its date as the gap allows.
    assert.ok(Math.abs(at(layout, "today").x - mark.x - (narrow ? MARK_GAP_NARROW : MARK_GAP)) < 1);
  }
});

test("other moments give way before a level does", () => {
  const path = pathOf(300, null, [level("reading", 150), { kind: "first_full_writing", date: shifted(-150) }]);
  const layout = wide(path);
  assert.deepEqual(layout.dropped.map((m) => m.kind), ["first_full_writing"]);
});

test("too small for labels, as with text twice as large on a phone: the marks alone, the newest level among them", () => {
  for (const width of [128, 150, 179, 220, 279]) {
    for (const length of [0, 3, 60, 300]) {
      for (const exam of [null, 0, 5, 200]) {
        const layout = pathLayout(pathOf(length, exam, [level("reading", 0), ...others(length)]), { width, bare: true, textOf: () => [] });
        const kinds = layout.marks.map((m) => m.kind);
        assert.deepEqual(kinds, ["start", "level", "today", "goal"], `${width} px, ${length} days`);
        assert.ok(layout.labels.every((label) => label === null));
        layout.marks.forEach((m, i) => {
          assert.ok(m.x - m.r >= 0 && m.x + m.r <= width);
          if (i > 0) assert.ok(m.x - m.r >= layout.marks[i - 1].x + layout.marks[i - 1].r, `${kinds[i - 1]} and ${kinds[i]} at ${width} px`);
        });
      }
    }
  }
});
