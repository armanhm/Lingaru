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

// A grammar topic (/grammar/topics/passe-compose-avoir), made up: a
// markdown explanation with a table (it must fit the sheet at 320 px, or
// scroll in its own box), a formula, three examples, two exceptions and two
// common mistakes.
const GRAMMAR_TOPIC = {
  id: 1,
  slug: "passe-compose-avoir",
  title: "Le passé composé avec avoir",
  summary: "Pour raconter une action finie dans le passé : hier, la semaine dernière, en 2019.",
  category_name: "Les temps et modes verbaux",
  cefr_level: "A2",
  status: "learning",
  mastery: 38,
  explanation: [
    "Le passé composé raconte une action **terminée**. La plupart des verbes le forment avec l'auxiliaire *avoir* au présent, suivi du participe passé.",
    "",
    "| Pronom | Avoir | Participe passé |",
    "| --- | --- | --- |",
    "| j' | ai | mangé |",
    "| tu | as | fini |",
    "| il, elle, on | a | pris |",
    "| nous | avons | attendu |",
    "| vous | avez | vu |",
    "| ils, elles | ont | ouvert |",
    "",
    "Le participe passé des verbes en *-er* finit en **-é** ; beaucoup de verbes en *-ir* finissent en **-i**.",
  ].join("\n"),
  formula: "sujet + avoir (présent) + participe passé",
  examples: [
    { fr: "Hier, Lucie a mangé une tarte aux prunes.", en: "Yesterday, Lucie ate a plum tart." },
    { fr: "Nous avons attendu le bus pendant vingt minutes.", en: "We waited for the bus for twenty minutes." },
    { fr: "Malik a ouvert la fenêtre du salon.", en: "Malik opened the living room window." },
  ],
  exceptions: [
    "Les verbes de mouvement comme aller, venir ou partir prennent être.",
    "Les verbes pronominaux (se lever, se souvenir) prennent toujours être.",
  ],
  common_mistakes: [
    { wrong: "J'ai allé au marché.", right: "Je suis allé au marché.", note: "Aller prend être." },
    { wrong: "Elle a finé ses devoirs.", right: "Elle a fini ses devoirs.", note: "Finir donne fini, pas finé." },
  ],
};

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
  { method: "get", path: /^\/grammar\/topics\/[^/]+\/$/, reply: () => GRAMMAR_TOPIC },
];
