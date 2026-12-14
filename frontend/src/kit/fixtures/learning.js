// The mistake journal count, flashcards due and the word of the day.

const WORDS = {
  fr: {
    french: "la bibliothèque",
    english: "library",
    pronunciation: "bi.bli.jɔ.tɛk",
    example: "Je travaille à la bibliothèque le samedi.",
  },
  en: {
    french: "to borrow",
    english: "to take something you will give back",
    pronunciation: "ˈbɒr.əʊ",
    example: "Can I borrow your umbrella?",
  },
};

export const learningRoutes = [
  // The journal: Progress reads only the count of open mistakes.
  { method: "get", path: "/progress/mistakes/", reply: () => ({ count: 7, results: [] }) },
  { method: "get", path: "/progress/srs/due/", reply: () => ({ count: 6, results: [] }) },
  { method: "get", path: "/content/vocabulary/random/", reply: ({ learner }) => WORDS[learner] },
];
