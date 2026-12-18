// The Practice place project's fixtures (Practice 1), for its frames in
// places/practice.js. Made up, the fields the API sends.

// The conjugation drill (/practice/conjugation): a few real verbs and tenses.
const CONJUGATION_VERBS = {
  verbs: ["parler", "finir", "prendre", "aller", "se souvenir"],
  tenses: ["présent", "imparfait", "passé composé", "futur simple", "conditionnel présent"],
};

// A lesson's quiz (/practice/quiz/1): a choice question with one long
// option (it must wrap at 320 px) and a translate question.
const QUIZ_QUESTIONS = [
  {
    id: 11,
    type: "mcq",
    prompt: "Que veut dire « la boulangerie du coin » ?",
    options: [
      "the corner bakery",
      "the bakery that opens early every morning on the little square near the station",
      "the baker's corner",
      "the round loaf",
    ],
  },
  { id: 12, type: "translate", prompt: "Translate: the plum tart" },
];
const QUIZ_RIGHT = { 11: "the corner bakery", 12: "la tarte aux prunes" };

export const practice1Routes = [
  { method: "get", path: "/progress/conjugation/verbs/", reply: () => CONJUGATION_VERBS },
  // Every answer is right, so a frame can be played through.
  {
    method: "post",
    path: "/progress/conjugation/check/",
    reply: ({ body }) => ({ is_correct: true, correct_answer: body?.answer ?? "" }),
  },
  { method: "post", path: "/practice/quiz/start/", reply: () => ({ session_id: 1, questions: QUIZ_QUESTIONS }) },
  // Right when the answer is the one above; a wrong one says why.
  {
    method: "post",
    path: "/practice/quiz/1/answer/",
    reply: ({ body }) => {
      const right = QUIZ_RIGHT[body?.question_id];
      const isCorrect = body?.answer === right;
      return {
        is_correct: isCorrect,
        correct_answer: right,
        explanation: isCorrect ? "" : "Le coin, c'est l'angle de la rue.",
      };
    },
  },
  {
    method: "post",
    path: "/practice/quiz/1/complete/",
    reply: () => ({ score: 1, total_questions: 2, lesson_title: "Au marché du samedi", xp_earned: 10 }),
  },
];
