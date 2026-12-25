import assert from "node:assert/strict";
import { test } from "node:test";
import { arrange, ideasOf, pairOf } from "./ideas.mjs";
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
  for (const signs of [["act", "move"], ["move", "act"], ["out", "in"]]) {
    const [first, second] = arrange(signs, box);
    assert.equal(first.left, 100);
    assert.equal(second.right, 900);
    assert.ok(first.right < second.left);
  }
});
