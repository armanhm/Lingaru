// The Practice place project's fixtures (Practice 1), for its frames in
// places/practice.js. Made up, the fields the API sends.

// The conjugation drill (/practice/conjugation): a few real verbs and tenses.
// As in the bank, "j'" stands before a vowel and a verb may lack a tense.
const REST = ["tu", "il/elle", "nous", "vous", "ils/elles"];
const JE = ["je", ...REST];
const J = ["j'", ...REST];
const CONJUGATION_VERBS = {
  verbs: ["aimer", "avoir", "parler", "se souvenir"],
  tenses: ["présent", "imparfait", "passé composé", "futur simple", "conditionnel présent"],
  conjugations: {
    aimer: { "présent": J, "passé composé": J },
    avoir: { "présent": J, "imparfait": J, "passé composé": J },
    parler: { "présent": JE, "imparfait": JE, "passé composé": J, "futur simple": JE },
    "se souvenir": { "présent": JE, "conditionnel présent": JE },
  },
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
  drill_count: 8,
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

// Today's review (/today/review?id=5), made up: four points of the kinds
// Today asks (a choice, a short answer, true or false), the first answered
// right, the second wrong with its explanation, two still open.
const REVIEW = {
  id: 5,
  mode: "due",
  date: "2026-12-18",
  due_found: 4,
  still_due: 2,
  steps: [
    "Found 4 due points",
    "2 came back from your mistakes: passer with être, adverbs in -ment",
    "Wrote 4 questions at your level (B1)",
  ],
  items: [
    {
      id: "r1",
      kind: "mcq",
      lang: "fr",
      prompt: "Que veut dire « emprunter un livre » ?",
      options: ["to borrow a book", "to lend a book", "to return a book"],
      answer: { given: "to borrow a book", correct: true, expected: "to borrow a book", explanation: "" },
    },
    {
      id: "r2",
      kind: "short",
      prompt: "Écris au passé composé : elles (passer) me voir hier.",
      answer: {
        given: "elles ont passé",
        correct: false,
        expected: "elles sont passées",
        explanation: "Passer, au sens de « venir », se conjugue avec être : sont passées, accordé avec elles.",
      },
    },
    { id: "r3", kind: "true_false", prompt: "« Calmement » est un adverbe." },
    {
      id: "r4",
      kind: "mcq",
      lang: "fr",
      prompt: "Complète : « Elle parle … »",
      options: ["doucement", "douce", "doux"],
    },
  ],
  summary: { answered: 2, total: 4, score: 1, helped: 0 },
  feedback: { not_useful: [] },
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
  { method: "get", path: /^\/core\/review\/\d+\/$/, reply: () => REVIEW },
  // Every answer is right, so a frame can be played through.
  {
    method: "post",
    path: /^\/core\/review\/\d+\/answer\/$/,
    reply: ({ body }) => ({
      correct: true,
      result: { given: body?.answer, correct: true, expected: body?.answer, explanation: "" },
      summary: { answered: 3, total: 4, score: 2, helped: 0 },
    }),
  },
  { method: "post", path: /^\/core\/review\/\d+\/feedback\/$/, reply: () => ({ not_useful: [] }) },
];
