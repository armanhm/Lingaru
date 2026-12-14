/*
 * The app's own icon set, Cahier: each icon is drawn as one pen line.
 *
 * Plain data, no JSX. One named export per icon: an array of nodes
 * `[tag, attributes]`, drawn on a 24 by 24 grid. Stroke, its width, caps,
 * joins and colour come from the svg (see createIcon.jsx), never from a
 * node. Two flags:
 *   pen: true  the one short stroke or dot drawn in the red pen
 *   dot: true  a filled dot (a circle of radius at most 1.5)
 * The rule is checked by scripts/icons/icons.test.mjs.
 */

/* Navigation */

// A house: the roof, the walls and the door in red pen.
export const home = [
  ["path", { d: "M3.5 11.5 12 4l8.5 7.5" }],
  ["path", { d: "M6 10v10h12V10" }],
  ["path", { d: "M10.5 20v-5h3v5", pen: true }],
];

// A page with its folded corner and the red margin line.
export const today = [
  ["path", { d: "M6 3.5h9l3.5 3.5v13.5H6z" }],
  ["path", { d: "M15 3.5V7h3.5" }],
  ["path", { d: "M9.5 3.5v17", pen: true }],
];

// A pencil, with the red line it has just written.
export const notes = [
  ["path", { d: "M5 18.25l1-4.5 10.5-10.5 3.5 3.5-10.5 10.5z" }],
  ["path", { d: "M14.5 5.25 18 8.75" }],
  ["path", { d: "M4 20.75h9", pen: true }],
];

// An open book, a red bookmark line on the right page.
export const topics = [
  ["path", { d: "M12 6.5v13" }],
  ["path", { d: "M12 6.5C10 5 7 4.6 3.5 5v13c3.5-.4 6.5 0 8.5 1.5 2-1.5 5-1.9 8.5-1.5V5C17 4.6 14 5 12 6.5z" }],
  ["path", { d: "M15 9.5h3", pen: true }],
];

// A compass: the ring, its north tick and the needle.
export const discover = [
  ["circle", { cx: 12, cy: 12, r: 8.5 }],
  ["path", { d: "M15.2 8.8 13.1 13.1 8.8 15.2 10.9 10.9z" }],
  ["path", { d: "M12 3.5V5" }],
];

// A folded newspaper with two lines of print and a red headline.
export const news = [
  ["path", { d: "M4 5h12.5v13.5a1.5 1.5 0 0 0 3 0V9h-3" }],
  ["path", { d: "M4 5v13.5A1.5 1.5 0 0 0 5.5 20H18" }],
  ["path", { d: "M7 9h6.5M7 12.5h6.5" }],
  ["path", { d: "M7 16h4", pen: true }],
];

// Two speech bubbles answering each other.
export const assistant = [
  ["path", { d: "M3.5 4.5H15v8H8.5l-3 2.7v-2.7h-2z" }],
  ["path", { d: "M17.5 9.5h3V17h-2v2.5L15.7 17h-4.2v-2" }],
];

// A small robot head: an antenna and two eyes.
export const agents = [
  ["rect", { x: 5, y: 8.5, width: 14, height: 11, rx: 1.5 }],
  ["path", { d: "M12 8.5v-4" }],
  ["circle", { cx: 9.5, cy: 14, r: 0.75, dot: true }],
  ["circle", { cx: 14.5, cy: 14, r: 0.75, dot: true }],
];

// A bound book with an e acute on its cover.
export const dictionary = [
  ["path", { d: "M6.5 3.5H18v17H6.5A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5z" }],
  ["path", { d: "M8.5 3.5v17" }],
  ["path", { d: "M10.9 13.6h4.7a2.35 2.35 0 1 0-.7 1.7" }],
  ["path", { d: "M12.6 9.6l1.7-1.9" }],
];

// The school's spiral notebook, the notes we wrote for everyone: rings
// through the left edge and two lines of writing.
export const ourNotes = [
  ["rect", { x: 6.5, y: 3.5, width: 13, height: 17, rx: 1.5 }],
  ["path", { d: "M4.5 6.75h4M4.5 10.25h4M4.5 13.75h4M4.5 17.25h4" }],
  ["path", { d: "M11.5 10.25h5M11.5 13.75h3.5" }],
];

// A line rising to its last point, marked in red.
export const progress = [
  ["path", { d: "M3.5 18.5l5-5 3.5 3 7.5-9" }],
  ["circle", { cx: 19.5, cy: 7.5, r: 1.4, dot: true, pen: true }],
];

// Sound waves leaving a point.
export const dictation = [
  ["circle", { cx: 6, cy: 12, r: 1.5, dot: true }],
  ["path", { d: "M10 8.5a5 5 0 0 1 0 7" }],
  ["path", { d: "M13.5 6a8.5 8.5 0 0 1 0 12" }],
  ["path", { d: "M17 3.8a12 12 0 0 1 0 16.4" }],
];

// A microphone on its stand.
export const pronunciation = [
  ["rect", { x: 9, y: 3.5, width: 6, height: 10, rx: 3 }],
  ["path", { d: "M5.5 11.5a6.5 6.5 0 0 0 13 0" }],
  ["path", { d: "M12 18v2.5" }],
];

// A pencil lifting from a ruled line, after a tick in red.
export const conjugation = [
  ["path", { d: "M10.5 14.5l.75-3.25 7-7 2.5 2.5-7 7z" }],
  ["path", { d: "M16.8 5.7l2.5 2.5" }],
  ["path", { d: "M3 19.5h17" }],
  ["path", { d: "M3.5 13.5l2 2 3.5-4", pen: true }],
];

// Two cards: the back one shows only where the front one leaves it.
export const flashcards = [
  ["path", { d: "M5.5 17.3Q4.4 17.5 4.2 16.3L3 9.1Q2.8 7.6 4.3 7.3l10.4-1.6q1-.2 1.1.8" }],
  ["rect", { x: 7.5, y: 8.5, width: 13, height: 10, rx: 1.5 }],
  ["path", { d: "M11 13.5h6" }],
];

// A die, its centre pip in red.
export const games = [
  ["rect", { x: 4.5, y: 4.5, width: 15, height: 15, rx: 1.5 }],
  ["circle", { cx: 9, cy: 9, r: 0.9, dot: true }],
  ["circle", { cx: 15, cy: 15, r: 0.9, dot: true }],
  ["circle", { cx: 12, cy: 12, r: 0.9, dot: true, pen: true }],
];

// A pen nib: its outline, breather hole and slit.
export const grammar = [
  ["path", { d: "M12 3l5 8.5-5 9-5-9z" }],
  ["circle", { cx: 12, cy: 10.5, r: 1.1 }],
  ["path", { d: "M12 12.6v7.9" }],
];

// A stopwatch, its running hand in red.
export const exam = [
  ["circle", { cx: 12, cy: 13.5, r: 7 }],
  ["path", { d: "M12 13.5v-4" }],
  ["path", { d: "M12 13.5l2.8 1.8", pen: true }],
  ["path", { d: "M10 3.5h4M12 3.5v3" }],
];

// A page with a rising line chart, the last stroke in red pen.
export const report = [
  ["path", { d: "M6 3.5h12v17H6z" }],
  ["path", { d: "M9 16.5v-3M12 16.5v-5" }],
  ["path", { d: "M9 9.5l3-2 3 1.5", pen: true }],
];

// The letters "Aa": a capital and a small a, words as they are written.
export const vocabulary = [
  ["path", { d: "M3.5 18.5 8 5.5l4.5 13M5.2 14h5.6" }],
  ["circle", { cx: 17.25, cy: 15.25, r: 3.25 }],
  ["path", { d: "M20.5 12v6.5" }],
];

// A plain page with a paragraph on it: the first line indented, the last short.
export const text = [
  ["rect", { x: 5.5, y: 3.5, width: 13, height: 17, rx: 1.5 }],
  ["path", { d: "M10.5 8.5h5M8.5 12h7M8.5 15.5h4.5" }],
];

// A screen with a play triangle in its middle.
export const video = [
  ["rect", { x: 3.5, y: 5.5, width: 17, height: 13, rx: 1.5 }],
  ["path", { d: "M10.5 9.25v5.5L15 12z" }],
];

// A dumbbell: two plates on a bar, for the exercises.
export const practice = [
  ["path", { d: "M3.5 12H6M9 12h6M18 12h2.5" }],
  ["rect", { x: 6, y: 6, width: 3, height: 12, rx: 1.5 }],
  ["rect", { x: 15, y: 6, width: 3, height: 12, rx: 1.5 }],
];

// A person: the head and the shoulders, for the learner's own place.
export const you = [
  ["circle", { cx: 12, cy: 8.5, r: 3.5 }],
  ["path", { d: "M5 20c.75-3.75 3.5-5.75 7-5.75s6.25 2 7 5.75" }],
];

/* Controls */

export const menu = [["path", { d: "M4 7.5h16M4 12h16M4 16.5h10" }]];

export const close = [["path", { d: "M6.5 6.5l11 11M17.5 6.5l-11 11" }]];

export const chevronDown = [["path", { d: "M6.5 9.5 12 15l5.5-5.5" }]];

export const search = [
  ["circle", { cx: 10.5, cy: 10.5, r: 6 }],
  ["path", { d: "M15 15l5 5" }],
];

export const plus = [["path", { d: "M12 5.5v13M5.5 12h13" }]];

// Two sliders.
export const settings = [
  ["path", { d: "M4 7.5h8.5M17.5 7.5H20M4 16.5h2.5M11.5 16.5H20" }],
  ["circle", { cx: 15, cy: 7.5, r: 2.3 }],
  ["circle", { cx: 9, cy: 16.5, r: 2.3 }],
];

// An open door frame and an arrow walking out of it.
export const logOut = [
  ["path", { d: "M10 4H6.5A1.5 1.5 0 0 0 5 5.5v13A1.5 1.5 0 0 0 6.5 20H10" }],
  ["path", { d: "M10.5 12H19.5M16 8.5l3.5 3.5-3.5 3.5" }],
];

// A window with its side panel; the arrow folds the panel away.
export const sidebarCollapse = [
  ["rect", { x: 3.5, y: 4.5, width: 17, height: 15, rx: 1.5 }],
  ["path", { d: "M9 4.5v15" }],
  ["path", { d: "M15.5 9.5 13 12l2.5 2.5" }],
];

// The same window; the arrow opens the panel out.
export const sidebarExpand = [
  ["rect", { x: 3.5, y: 4.5, width: 17, height: 15, rx: 1.5 }],
  ["path", { d: "M9 4.5v15" }],
  ["path", { d: "M13 9.5l2.5 2.5-2.5 2.5" }],
];

// Three quarters of a circle, the pen still moving.
export const spinner = [["path", { d: "M12 4a8 8 0 1 0 8 8" }]];

// A tray with a low front edge.
export const inbox = [
  ["path", { d: "M3.5 13 6 5h12l2.5 8v5.5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z" }],
  ["path", { d: "M3.5 13h5l1 2h5l1-2h5" }],
];

// A loudspeaker and two waves: play the sound.
export const play = [
  ["path", { d: "M3.5 9.5H7l4.5-4v13L7 14.5H3.5z" }],
  ["path", { d: "M15 9a4.5 4.5 0 0 1 0 6" }],
  ["path", { d: "M17.5 6.5a8 8 0 0 1 0 11" }],
];

/* States */

// A single tick: done.
export const check = [["path", { d: "M5 12.5l4.5 4.5 9.5-10" }]];

export const success = [
  ["circle", { cx: 12, cy: 12, r: 8.5 }],
  ["path", { d: "M8.5 12.5 11 15l4.5-5.5" }],
];

export const error = [
  ["circle", { cx: 12, cy: 12, r: 8.5 }],
  ["path", { d: "M9.5 9.5l5 5M14.5 9.5l-5 5" }],
];

export const warning = [
  ["path", { d: "M11.3 5.3Q12 4 12.7 5.3l7.1 12.9q.7 1.3-.8 1.3H5q-1.5 0-.8-1.3z" }],
  ["path", { d: "M12 9.5V13.5" }],
  ["circle", { cx: 12, cy: 16.4, r: 0.9, dot: true }],
];

export const info = [
  ["circle", { cx: 12, cy: 12, r: 8.5 }],
  ["path", { d: "M12 11v5.5" }],
  ["circle", { cx: 12, cy: 8, r: 0.9, dot: true }],
];
