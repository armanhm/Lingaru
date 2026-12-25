// Mode-specific frames for Today's Bento widget board: Exam (Readiness first)
// and Agentic (Quick Ask first), both for Camille learning French.
// The session has its own page, one click from the first page.
export const TODAY_SCREENS = [
  { id: "today-session", route: "/today/session", learner: "fr" },
  { id: "today-exam", route: "/today", learner: "fr", mode: "exam" },
  { id: "today-agentic", route: "/today", learner: "fr", mode: "agentic" },
];
