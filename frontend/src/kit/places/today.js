// The first page for four learners, from no practice yet to a year with four
// active weeks, and for a learner in agentic mode (with the quick question).
// Small variants: the session done, an exam tomorrow, one level confirmed lately,
// a level given that is already the goal, and a board of which some parts, or
// all but the session, could not be loaded. The session has its own page, one click away.
export const TODAY_SCREENS = [
  { id: "today-first-day", route: "/today", learner: "fr", history: "none" },
  { id: "today-three-days", route: "/today", learner: "fr", history: "threeDays" },
  { id: "today-exam", route: "/today", learner: "fr", mode: "exam", history: "fiveMonths" },
  { id: "today-quiet-year", route: "/today", learner: "fr", history: "quietYear" },
  { id: "today-done", route: "/today", learner: "fr", history: "done" },
  { id: "today-exam-tomorrow", route: "/today", learner: "fr", history: "examTomorrow" },
  { id: "today-one-level", route: "/today", learner: "fr", history: "oneLevel" },
  { id: "today-same-level", route: "/today", learner: "fr", history: "sameLevel" },
  { id: "today-missing", route: "/today", learner: "fr", history: "missing" },
  { id: "today-home-down", route: "/today", learner: "fr", history: "homeDown" },
  { id: "today-agentic", route: "/today", learner: "fr", mode: "agentic" },
  { id: "today-session", route: "/today/session", learner: "fr" },
];
