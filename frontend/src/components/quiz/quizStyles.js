import { GLASS_FOCUS, cx } from "../ui";

// The look the quiz's own question types share (match the pairs, the odd
// word, build the sentence, spot the mistake, what did you hear), in the
// exercise card on glass. In their own module so the components' files
// export components only (react-refresh).

// The question's name and its line, at the top of the card.
export const QUIZ_TITLE = "m-0 text-h3 break-words text-fg";
export const QUIZ_LINE = "m-0 mx-auto mt-2 max-w-md text-small text-fg-2";

const BASE =
  "glass-control flex min-h-11 cursor-pointer items-center text-body break-words " +
  "transition-colors duration-150 ease-out motion-reduce:transition-none disabled:cursor-default " +
  GLASS_FOCUS;

// A choice that fills its cell (an option, one side of a pair). Its layout
// inside (the gap, the alignment) is the question's own.
export const QUIZ_TILE = cx(BASE, "w-full rounded-lg px-3 py-2.5");
// A word in a row of words (a sentence to build or to check).
export const QUIZ_CHIP = cx(BASE, "gap-1.5 rounded-full px-4 py-2");

// A tile's or chip's state. The colour never speaks alone: a right or wrong
// one also carries an icon or a word. The chosen fill is important because the
// solid fallback of glass-control (index.css, no blur) comes later than it.
export const QUIZ_TILE_STATE = {
  open: "text-fg enabled:hover:bg-(--control-hover)",
  chosen: "bg-(--item-chosen)! font-bold text-fg",
  right: "font-semibold text-ok",
  wrong: "font-semibold text-err",
  missed: "font-semibold text-warn",
  rest: "text-fg-2",
};
