// The Practice place project's fixtures (Practice 1), for its frames in
// places/practice.js. Made up, the fields the API sends.

// The conjugation drill (/practice/conjugation): a few real verbs and tenses.
const CONJUGATION_VERBS = {
  verbs: ["parler", "finir", "prendre", "aller", "se souvenir"],
  tenses: ["présent", "imparfait", "passé composé", "futur simple", "conditionnel présent"],
};

export const practice1Routes = [
  { method: "get", path: "/progress/conjugation/verbs/", reply: () => CONJUGATION_VERBS },
  // Every answer is right, so a frame can be played through.
  {
    method: "post",
    path: "/progress/conjugation/check/",
    reply: ({ body }) => ({ is_correct: true, correct_answer: body?.answer ?? "" }),
  },
];
