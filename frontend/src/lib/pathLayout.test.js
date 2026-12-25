import test from "node:test";
import assert from "node:assert/strict";
import { HISTORIES } from "../kit/fixtures/histories.js";
import { MARK_GAP, pathLayout } from "./pathLayout.js";

const { none, threeDays, fiveMonths, quietYear } = HISTORIES;
const goalOn = (path, date, over = {}) => ({ ...path, goal: { ...path.goal, date, ...over } });

// What the page writes at each mark, at the lengths it has in each language.
const EN = {
  start: ["Your start", "21 September"],
  today: ["You, today", "Listening already shows B2, to confirm"],
  goal: ["Your TCF, 14 September", "NCLC 7", "Change your goal"],
  level: ["Listening: B1 confirmed", "2 November"],
  first_full_writing: ["First full writing test", "9 October"],
  best_run: ["14 days in a row", "1 December"],
};
const FR = {
  start: ["Ton point de départ", "21 septembre 2025"],
  today: ["Toi, aujourd'hui", "Compréhension écrite : déjà B2, à confirmer"],
  goal: ["Ton TCF, le 14 septembre", "NCLC 7", "Modifier ton objectif"],
  level: ["Lecture : B1 confirmé", "2 novembre"],
  first_full_writing: ["Première épreuve écrite complète", "9 octobre"],
  best_run: ["14 jours de suite", "1er décembre"],
};
const text = (words, narrow) => (mark) =>
  words[mark.kind].slice(0, narrow ? (mark.kind === "today" ? 1 : 2) : 3).map((line, i) => ({
    text: narrow ? line.replace(/, .*/, "").slice(0, 16) : line,
    size: mark.kind === "today" && i === 0 ? (narrow ? 16 : 22) : 14,
    height: mark.kind === "today" && i === 0 ? 28 : 20,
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
          assert.ok(marks[i].x - marks[i - 1].x >= MARK_GAP, `${kinds[i - 1]} and ${kinds[i]} are apart`);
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
