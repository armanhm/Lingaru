// The two ideas of a video, and the signs that stand for them. Signs come in pairs, each
// sign being what the other is not. There are two families:
// - on a line of time, a bar for what was going on and a point for what happened;
// - on a path, always with the same alphabet: a disc is what moves or acts, a ring is a
//   place, a square is a thing, a dashed line is only imagined.
import { IDEA_COLOURS } from "./theme.mjs";

// Radius of the ring that stands for a place.
export const PLACE = 78;
const APART = 110;
// A path is no longer than this, however wide the panel.
const LONGEST = 900;
export const endOf = ({ left, right }, scale = 1) => Math.min(right, left + LONGEST * scale);
// Where a point lands, as a part of the width of the panel.
export const MOMENT = 0.68;

// Both roads start as one, up to the fork.
export const START = 20;
const ROAD_END = 42;
const FORK = 0.36;
export const roadOf = (l, r, k = 1) => ({
  from: l + START * k,
  fork: l + FORK * (r - l),
  end: r - ROAD_END * k,
  disc: ROAD_END * k,
});

// Where the label of a path starts: under its sign, away from the sentence, and clear of the
// ring something comes out of.
export const labelAt = (sign, left, scale = 1) => (sign === "out" ? left + 2 * PLACE * scale + 24 : left);
// How far it may go: up to the ring something goes into; over an imagined road, as long as
// the road is still low.
const LOW = 0.3;
export function labelEnd(sign, place, isAbove) {
  if (sign === "in") return endOf(place) - 2 * PLACE;
  if (!isAbove) return Infinity;
  const { fork, end } = roadOf(place.left, endOf(place));
  return fork + LOW * (end - fork);
}
// When both roads are drawn, the imagined one has its label above.
export const isLabelAbove = (sign) => sign === "imagined";

const shared = (box) => [box, box];
const halves = ({ left, right }) => {
  const middle = (left + right) / 2;
  return [
    { left, right: middle - APART / 2 },
    { left: middle + APART / 2, right },
  ];
};
const joined = ({ left, right }) => {
  const middle = (left + right) / 2;
  return [
    { left, right: middle + PLACE },
    { left: middle - PLACE, right },
  ];
};

// `signs` in the order they are drawn when a video shows both; `together` says how they
// share the line, when they come in that order.
export const PAIRS = [
  { signs: ["bar", "point"], together: shared, always: true },
  { signs: ["in", "out"], together: joined },
  { signs: ["act", "move"], together: halves },
  { signs: ["open", "imagined"], together: shared, always: true },
];

export const pairOf = (a, b) => PAIRS.find(({ signs }) => a !== b && signs.includes(a) && signs.includes(b));

// Where each of two signs stands on one line, given in the order they are said.
export function arrange([first, second], box) {
  const { signs, together, always } = pairOf(first, second);
  return (always || signs[0] === first ? together : halves)({ left: box.left, right: box.right });
}

// The ideas by their id, each with its colour: warm for the first, blue for the second.
export const ideasOf = (ideas) =>
  Object.fromEntries(ideas.map((idea, i) => [idea.id, { ...idea, colour: IDEA_COLOURS[i] }]));
