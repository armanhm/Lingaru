// The edge of a word game's letter circles (Word scramble's slots and tiles,
// Missing letter's blanks): the ink at 50 % by day and 40 % at night, the
// least that keeps 3:1 against the card's glass over every sky (WCAG 1.4.11),
// gated in scripts/tokens/contrast.test.mjs, which reads this line. The
// app-wide glass edge (--glass-edge) is left as it is.
export const GAME_EDGE = "border-fg/50 dark:border-fg/40";
