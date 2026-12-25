import assert from "node:assert/strict";
import { test } from "node:test";
import { aheadOf, aroundOf, arrange, ideasOf, inDrawnOrder, isLabelAbove, labelAt, labelEnd, PAIRS, pairOf } from "./ideas.mjs";
import { IDEA_COLOURS } from "./theme.mjs";

const ideas = [
  { id: "en", label: "en", sign: "out" },
  { id: "y", label: "y", sign: "in" },
];

test("the first idea is warm and the second is blue, in the whole video", () => {
  const { en, y } = ideasOf(ideas);
  assert.deepEqual(en, { id: "en", label: "en", sign: "out", colour: IDEA_COLOURS[0] });
  assert.equal(y.colour, IDEA_COLOURS[1]);
});

test("signs come in pairs, in either order", () => {
  assert.ok(pairOf("bar", "point"));
  assert.equal(pairOf("in", "out"), pairOf("out", "in"));
  assert.equal(pairOf("bar", "out"), undefined);
  assert.equal(pairOf("bar", "bar"), undefined);
});

const box = { left: 100, right: 900 };

test("a bar and a point, or two roads, share the whole line", () => {
  assert.deepEqual(arrange(["bar", "point"], box), [box, box]);
  assert.deepEqual(arrange(["imagined", "open"], box), [box, box]);
});

test("what goes in and then comes out does so at one place", () => {
  const [inward, outward] = arrange(["in", "out"], box);
  assert.equal(inward.left, 100);
  assert.equal(outward.right, 900);
  assert.equal((inward.right + outward.left) / 2, 500);
  // Both signs draw the same ring: they overlap by its width.
  assert.ok(inward.right > outward.left);
});

test("other signs stand side by side, in the order they are said", () => {
  for (const signs of [["act", "move"], ["move", "act"], ["out", "in"], ["act", "via"], ["acted", "act"], ["after", "before"], ["none", "some"], ["behind", "ahead"], ["chosen", "nameless"], ["anyone", "act"], ["act", "blocked"]]) {
    const [first, second] = arrange(signs, box);
    assert.equal(first.left, 100);
    assert.equal(second.right, 900);
    assert.ok(first.right < second.left);
  }
});

test("a sign may be in several pairs, but no pair is there twice", () => {
  assert.deepEqual(pairOf("via", "act").signs, ["act", "via"]);
  assert.deepEqual(pairOf("act", "acted").signs, ["act", "acted"]);
  assert.equal(pairOf("via", "acted"), undefined);
  const names = PAIRS.map(({ signs }) => [...signs].sort().join(" "));
  assert.equal(new Set(names).size, names.length);
});

test("the two ideas are drawn in the order of their pair, whichever the script names first", () => {
  for (const { signs: [first, second] } of PAIRS) {
    const [a, b] = [{ sign: first }, { sign: second }];
    assert.deepEqual(inDrawnOrder([a, b]), [a, b]);
    assert.deepEqual(inDrawnOrder([b, a]), [a, b]);
  }
});

test("what came before a moment and what followed it stand on either side of it, on one line", () => {
  assert.deepEqual(arrange(["next", "earlier"], box), [box, box]);
  const { earlier, mark, next } = aroundOf(100, 900);
  assert.ok(100 < earlier && earlier < mark && mark < next && next < 900);
});

test("their labels do not share a line, and only the later one starts after the moment", () => {
  assert.ok(isLabelAbove("earlier") && !isLabelAbove("next"));
  assert.equal(labelAt("earlier", box), 100);
  assert.ok(labelAt("next", box) > aroundOf(100, 900).mark);
  // Only an imagined road rises into its label.
  assert.equal(labelEnd("earlier", box, true), Infinity);
  assert.ok(labelEnd("imagined", box, true) < 900);
});

test("what comes soon and what comes later share one line that starts at now", () => {
  assert.deepEqual(arrange(["later", "soon"], box), [box, box]);
  const { now, soon, later } = aheadOf(100, 900);
  assert.ok(100 < now && now < soon && later < 900);
  // Later is much further away than soon, and each stands under or over its own half.
  assert.ok(later - now > 3 * (soon - now));
  assert.ok(isLabelAbove("soon") && !isLabelAbove("later"));
  assert.equal(labelAt("soon", box), 100);
  assert.equal(labelAt("later", box), 500);
});
