// The three ratings of a flashcard in button order (keys 1, 2, 3): the
// server's name, the button's tone and the direction of the swipe.
export const RATINGS = [
  { dir: "left", rating: "again", tone: "again" },
  { dir: "down", rating: "hard", tone: "hard" },
  { dir: "right", rating: "good", tone: "easy" },
];

// How long a rated card takes to fly off, in ms.
export const FLY_DURATION = 300;

// Room kept over the card when focus scrolls to it, so the line with Undo
// stays in view under the bar (large text, small screens).
export const CARD_SCROLL = "scroll-mt-38";
