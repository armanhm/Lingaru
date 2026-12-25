// The exam mode frames: the start screen (with a test unfinished), a reading
// test in progress, a listening test before its play, a paused reading test,
// the review of a finished test, and the writing test's start screen, third
// task and result, then training (the writing start and a writing task with its
// help), joined with the other places' frames in
// PLACE_SCREENS (kitState). The hub with its "Mode examen" and "Reprendre"
// is Practice 2's exam prep frame. Fixtures: fixtures/examMode.js.
export const EXAM_MODE_SCREENS = [
  { id: "exam-mode-start", route: "/exam-prep/CO/exam/start", learner: "fr" },
  { id: "exam-mode-ce", route: "/exam-prep/CE/exam/91", learner: "fr" },
  { id: "exam-mode-co", route: "/exam-prep/CO/exam/92", learner: "fr" },
  { id: "exam-mode-paused", route: "/exam-prep/CE/exam/94", learner: "fr" },
  { id: "exam-mode-review", route: "/exam-prep/CE/exam/93", learner: "fr" },
  { id: "exam-mode-ee-start", route: "/exam-prep/EE/exam/start", learner: "fr" },
  { id: "exam-mode-ee", route: "/exam-prep/EE/exam/95", learner: "fr" },
  { id: "exam-mode-ee-review", route: "/exam-prep/EE/exam/96", learner: "fr" },
  { id: "training-ee-start", route: "/exam-prep/EE/training", learner: "fr" },
  { id: "training-ee", route: "/exam-prep/EE/training/97", learner: "fr" },
];
