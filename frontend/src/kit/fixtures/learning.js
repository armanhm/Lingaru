// The mistake journal count, the flashcards due and the word of the day.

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

// The due flashcards (/practice/srs): six made-up cards per learner, the
// fields the API sends. The count is what Today and Practice show.
const card = (id, french, english, pronunciation, example_sentence) => ({
  id, french, english, pronunciation, example_sentence,
  ease_factor: 2.5, interval_days: 1, repetitions: 2, last_quality: 3, next_review_at: null,
});
const DUE_CARDS = {
  fr: [
    card(1, "la bibliothèque", "library", "bi.bli.jɔ.tɛk", "J'emprunte trois livres à la bibliothèque."),
    card(2, "le marché", "market", "maʁ.ʃe", "Camille fait ses courses au marché le dimanche."),
    card(3, "la gare", "station", "ɡaʁ", ""),
    card(4, "emprunter", "to borrow", "ɑ̃.pʁœ̃.te", "Tu peux emprunter mon parapluie."),
    card(5, "le pont", "bridge", "pɔ̃", "Le pont traverse la rivière."),
    card(6, "doucement", "gently", "dus.mɑ̃", ""),
  ],
  en: [
    card(1, "emprunter", "to borrow", "ˈbɒr.əʊ", "Can I borrow your umbrella?"),
    card(2, "le marché", "market", "ˈmɑː.kɪt", "Léa buys bread at the market."),
    card(3, "la gare", "station", "ˈsteɪ.ʃən", ""),
    card(4, "le pont", "bridge", "brɪdʒ", "The bridge crosses the river."),
    card(5, "doucement", "gently", "ˈdʒent.li", ""),
    card(6, "la bibliothèque", "library", "ˈlaɪ.brər.i", "I study at the library on Saturdays."),
  ],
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
  { method: "get", path: "/progress/srs/due/", reply: ({ learner }) => ({ count: 6, cards: DUE_CARDS[learner] }) },
  { method: "post", path: "/progress/srs/review/", reply: () => ({}) },
  { method: "get", path: "/content/vocabulary/random/", reply: ({ learner }) => WORDS[learner] },
  // One made-up agent, so /agents/<slug> can be checked in a frame (the
  // composer above the menu).
  { method: "get", path: /^\/agents\/[^/]+\/$/, reply: () => AGENT },
  { method: "post", path: /^\/agents\/[^/]+\/start\/$/, reply: () => ({ conversation_id: 1 }) },
  { method: "get", path: /^\/agents\/[^/]+\/runs\/$/, reply: () => [] },
];
