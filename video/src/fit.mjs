import { typeset } from "./script/typography.mjs";
import { MIN_TEXT } from "./theme.mjs";

// Room under a line for the sign of a marked word.
export const LINE_HEIGHT = 1.3;
export const TRACKING = -0.02;

// Widths of Onest's letters at the weight of big text, for a size of 1: measured in the
// browser and rounded up per group, so text always fits where this says it does.
const LETTERS = [
  [/[ijlI.,:;!\u2019 \u00a0]/, 0.29],
  [/[frt]/, 0.39],
  [/[mwMWœŒæÆ]/, 0.97],
  [/\p{Lu}/u, 0.77],
];
const measure = (groups) => (letter) => groups.find(([group]) => group.test(letter))?.[1] ?? 0.62;
const letterWidth = (letter) => measure(LETTERS)(letter) + TRACKING;
const widthOf = (text) => [...text].reduce((sum, letter) => sum + letterWidth(letter), 0);

// A label cannot shrink or wrap, so it is measured more closely. It has no tracking.
const LABEL_LETTERS = [[/[aàâcçeéèêëksvxz]/, 0.58], [/m/, 0.85], ...LETTERS];
export const labelWidth = (text, size) =>
  [...typeset(text)].reduce((sum, letter) => sum + measure(LABEL_LETTERS)(letter), 0) * size;

// How many lines `text` takes at a size, each of its own lines starting a new one; Infinity
// when one of its words is too wide.
export function countLines(text, width, size) {
  return text.split("\n").reduce((sum, line) => sum + linesOf(line, width / size), 0);
}

function linesOf(text, room) {
  const space = letterWidth(" ");
  let lines = 1;
  let used = 0;
  for (const word of typeset(text).split(" ").map(widthOf)) {
    if (word > room) return Infinity;
    if (used > 0 && used + space + word > room) {
      lines += 1;
      used = word;
    } else used += (used > 0 ? space : 0) + word;
  }
  return lines;
}

// Whether `text` fits in its room at the smallest size allowed.
export const fits = (text, { width, height }) =>
  countLines(text, width, MIN_TEXT) * MIN_TEXT * LINE_HEIGHT <= height;

// How much smaller text may get to take one line fewer.
const WORTH_A_LINE = 0.72;

// The biggest size, up to `max`, at which `text` wraps inside `width` and `height`; a
// little smaller when that saves a line.
export function fitText(text, { width, height, max }) {
  const biggest = (from, most) => {
    for (let size = from; size > MIN_TEXT; size -= 2) {
      const lines = countLines(text, width, size);
      if (lines <= most && lines * size * LINE_HEIGHT <= height) return size;
    }
    return MIN_TEXT;
  };
  const size = biggest(max, Infinity);
  const tighter = biggest(size, countLines(text, width, size) - 1);
  return tighter >= size * WORTH_A_LINE ? tighter : size;
}
