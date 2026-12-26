// The Ask place's frames on the board ("Places"): its pages on their page
// patterns, each at both sizes. The agents are made up (fixtures/learning.js).
export const ASK_SCREENS = [
  { id: "ask-agents", route: "/agents", learner: "fr" },
  { id: "ask-agent-run", route: "/agents/tuteur", learner: "fr" },
  // Grammar Coach: a weak point, and a learner about whom nothing is known yet. Both can
  // be worked through (fixtures/coach.js); ?coach=used-up is one without the AI.
  { id: "ask-coach", route: "/agents/grammar-coach", learner: "fr" },
  { id: "ask-coach-new", route: "/agents/grammar-coach?coach=new", learner: "fr" },
];
