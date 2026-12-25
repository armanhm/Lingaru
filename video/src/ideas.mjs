// The two ideas of a video, and the signs that stand for them. Signs come in pairs, each
// sign being what the other is not. There are two families:
// - on a line of time, a bar for what was going on and a point for what happened;
// - on a path, always with the same alphabet: a disc is what moves or acts, a ring is a
//   place, a square is a thing, a dashed line is only imagined.
import { IDEA_COLOURS } from "./theme.mjs";

// Radius of the ring that stands for a place.
export const PLACE = 78;
const APART = 110;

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
