// The mistake journal count, flashcards due and the word of the day.

const WORDS = {
  fr: {
    french: "la bibliothèque",
    english: "library",
    pronunciation: "bi.bli.jɔ.tɛk",
    example: "Je travaille à la bibliothèque le samedi.",
  },
  // English rows keep the English headword in `english`, its French meaning in `french`.
  en: {
    english: "to borrow",
    french: "emprunter",
    pronunciation: "ˈbɒr.əʊ",
    example: "Can I borrow your umbrella?",
  },
};

const AGENT = {
  slug: "tuteur",
  name: "Tuteur de conjugaison",
  tagline: "Révise les temps en parlant",
  description: "Un agent qui te fait conjuguer au fil d'une conversation.",
  mode: "conversation",
  tint: "from-accent-400 to-accent-600",
  capabilities: ["Corrige tes verbes"],
  best_for: ["B1"],
  suggested_questions: ["Fais-moi réviser le passé composé."],
};

export const learningRoutes = [
  // The journal: Progress reads only the count of open mistakes.
  { method: "get", path: "/progress/mistakes/", reply: () => ({ count: 7, results: [] }) },
  { method: "get", path: "/progress/srs/due/", reply: () => ({ count: 6, results: [] }) },
  { method: "get", path: "/content/vocabulary/random/", reply: ({ learner }) => WORDS[learner] },
  // One made-up agent, so /agents/<slug> can be checked in a frame (the
  // composer above the menu).
  { method: "get", path: /^\/agents\/[^/]+\/$/, reply: () => AGENT },
  { method: "post", path: /^\/agents\/[^/]+\/start\/$/, reply: () => ({ conversation_id: 1 }) },
  { method: "get", path: /^\/agents\/[^/]+\/runs\/$/, reply: () => [] },
];
