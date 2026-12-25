import { KIT_HISTORIES } from "./firstPage";
import { getKitHistory, getKitMode } from "./users";

// Today's session for Camille, mid-way: the first two of eight questions
// answered (one right, one with its correction), six still open.

function localIsoDate(d = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const TODAY_FR = {
  id: 42,
  date: localIsoDate(),
  status: "full",
  minutes: 8,
  interests_set: true,
  article: {
    id: 9,
    topic: "culture",
    title: "Une bibliothèque ouverte toute la nuit",
    article_fr:
      "À Lyon, une bibliothèque de quartier reste ouverte jusqu'à deux heures du matin pendant l'hiver. " +
      "Les étudiants viennent y réviser au chaud, et des familles passent après le dîner pour emprunter des livres.\n\n" +
      "« Le soir, c'est plus calme, on se concentre mieux », explique une habituée. " +
      "La mairie veut maintenant essayer la même idée dans deux autres quartiers.",
    article_en:
      "In Lyon, a neighbourhood library stays open until two in the morning during the winter. " +
      "Students come to revise in the warm, and families drop by after dinner to borrow books.\n\n" +
      "\"In the evening it's quieter, you concentrate better,\" says a regular. " +
      "The city hall now wants to try the same idea in two other neighbourhoods.",
    key_vocabulary: [
      { fr: "emprunter", en: "to borrow" },
      { fr: "une habituée", en: "a regular" },
      { fr: "réviser", en: "to revise" },
      { fr: "la mairie" },
    ],
  },
  weather: {
    city: "Toronto",
    condition: "snow",
    low: -6,
    high: -1,
    text_fr: "À Toronto aujourd'hui, il neige. Il fait entre moins six et moins un degré : mets ton écharpe.",
    text_en: "In Toronto today, it is snowing. It is between minus six and minus one degree: wear your scarf.",
    words: [
      { fr: "la neige", en: "snow" },
      { fr: "il neige", en: "it is snowing" },
      { fr: "une écharpe", en: "a scarf" },
    ],
  },
  items: [
    {
      id: "q1",
      kind: "mcq",
      lang: "fr",
      prompt: "Jusqu'à quelle heure la bibliothèque est-elle ouverte ?",
      options: ["minuit", "deux heures du matin", "six heures du matin"],
      answer: { given: "deux heures du matin", correct: true, expected: "deux heures du matin", explanation: "" },
    },
    {
      id: "q2",
      kind: "short",
      prompt: "Écris au passé composé : les familles (passer) après le dîner.",
      answer: {
        given: "les familles ont passé",
        correct: false,
        expected: "les familles sont passées",
        explanation: "Passer, au sens de « venir », se conjugue avec être : sont passées, accordé avec les familles.",
      },
    },
    { id: "q3", kind: "true_false", prompt: "La mairie veut fermer la bibliothèque le soir." },
    {
      id: "q4",
      kind: "mcq",
      lang: "fr",
      prompt: "Choisis le bon mot : « Le soir, c'est plus … »",
      options: ["calme", "calmement", "calmer"],
    },
    { id: "q5", kind: "short", prompt: "Traduis : to borrow a book" },
    { id: "q6", kind: "true_false", prompt: "Les étudiants viennent à la bibliothèque pour réviser au chaud." },
    {
      id: "q7",
      kind: "mcq",
      lang: "fr",
      prompt: "Complète : « Le soir, on se concentre … »",
      options: ["mieux", "meilleur", "bon"],
    },
    { id: "q8", kind: "short", prompt: "Écris l'adverbe en -ment de « calme »." },
  ],
  examples: [
    { fr: "J'emprunte deux livres par semaine.", en: "I borrow two books a week.", point: "" },
    { fr: "Elles sont passées me voir hier.", en: "They came by to see me yesterday.", point: "" },
  ],
  practice: [
    {
      id: "w1",
      kind: "write",
      prompt: "Raconte en trois ou quatre phrases un endroit où tu aimes travailler.",
      target: "le présent et les prépositions de lieu",
      answer: null,
    },
  ],
  steps: [
    "Chose 2 of your recurring mistakes: passer with être, adverbs in -ment",
    "Found an article on culture, one of your interests",
    "Wrote 8 questions at your level (B1)",
    "Added the weather in Toronto",
  ],
  answered: 2,
  total: 8,
  score: 1,
  targets: [
    {
      key: "grammar.passe-compose-etre",
      label_fr: "passer avec être",
      label_en: "passer with être",
      kind: "grammar",
      grammar_slug: "passe-compose-etre",
      attempts: 6,
      strength: 0.42,
      reason: "came_back",
    },
    {
      key: "grammar.adverbes-ment",
      label_fr: "les adverbes en -ment",
      label_en: "adverbs in -ment",
      kind: "grammar",
      grammar_slug: "adverbes-ment",
      attempts: 4,
      strength: 0.65,
      reason: "due",
    },
    {
      key: "word.emprunter",
      label_fr: "emprunter",
      label_en: "to borrow",
      kind: "word",
      grammar_slug: null,
      attempts: 0,
      strength: null,
      reason: "new_word",
    },
  ],
  returning_mistakes: 2,
  feedback: { not_useful: [], rating: null, less_topic: false },
};

const TOPICS = ["politics", "sports", "culture", "economy", "science", "tech", "society", "environ", "world"];
const PICKED = ["culture", "science", "environ"];

function pastIsoDate(daysAgo) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return localIsoDate(d);
}

export const HOME_FR = {
  ...KIT_HISTORIES.threeDays.home,
  date: localIsoDate(),
  daily_goal: {
    goal_minutes: 15,
    estimated_minutes: 8,
    activities_today: 5,
    goal_reached: false,
  },
  rhythm: {
    streak: 5,
    longest_streak: 12,
    srs_due: 12,
    core_review: { due: 6, next_due_at: null, has_practised: true, open_review_id: null },
    week_xp: 145,
    week_days: [
      { date: pastIsoDate(6), active: true, xp: 30 },
      { date: pastIsoDate(5), active: false, xp: 0 },
      { date: pastIsoDate(4), active: true, xp: 25 },
      { date: pastIsoDate(3), active: true, xp: 20 },
      { date: pastIsoDate(2), active: true, xp: 40 },
      { date: pastIsoDate(1), active: true, xp: 15 },
      { date: pastIsoDate(0), active: true, xp: 15 },
    ],
  },
  daily_pick: {
    kind: "word",
    point_key: "word.emprunter",
    vocab_id: 142,
    headword: "emprunter",
    meaning: "to borrow",
    pronunciation: "ɑ̃.pʁœ̃.te",
    example: "J'emprunte deux livres par semaine.",
    source: "lesson",
    source_id: 12,
    reason: "new_word",
    saved_to_srs: false,
  },
  readiness: {
    kind: "points",
    weakest: [
      {
        key: "grammar.passe_etre",
        label_fr: "passer avec être",
        label_en: "verbs taking être",
        kind: "grammar",
        strength: 0.34,
        grammar_slug: "passe-compose-etre",
      },
      {
        key: "grammar.adverbes_ment",
        label_fr: "les adverbes en -ment",
        label_en: "adverbs in -ment",
        kind: "grammar",
        strength: 0.48,
        grammar_slug: null,
      },
    ],
  },
  quick_ask: {
    suggestions: [
      { kind: "explain_point", label: "passer avec être" },
      { kind: "article_discussion", label: "Une bibliothèque ouverte toute la nuit" },
    ],
    agents: [
      { slug: "grammar-coach", name: "Grammar Coach", tagline: "Clear rules and examples" },
      { slug: "writing-partner", name: "Writing Partner", tagline: "Short essay feedback" },
      { slug: "dialogue-host", name: "Dialogue Host", tagline: "Everyday conversations" },
    ],
  },
};

export const HOME_EXAM_READINESS = {
  kind: "tcf",
  target: { nclc: 7, band: "B2", upper_of_band: false, next_band: "C1" },
  exam_date: "2027-02-07",
  weeks_left: { weeks: 7, passed: false },
  // The real build_report shape: behind wins over not_enough, so only writing is named.
  overall: { status: "behind", sections: ["writing"] },
  sections: [
    { skill: "listening", exam: { band: "B2", below: false, confirmed: true, tests: 3, full: 0 }, daily: { band: "B2", answers: 24, practised: true }, status: "at_target" },
    { skill: "reading", exam: { band: "B2", below: false, confirmed: false, tests: 2, full: 0 }, daily: { band: "B2", answers: 31, practised: true }, status: "not_enough" },
    { skill: "writing", exam: { band: "B1", below: false, confirmed: true, tests: 2, full: 1 }, daily: { band: "B1", answers: 4, practised: true }, status: "below_target" },
    { skill: "speaking", exam: { band: null, below: false, confirmed: false, tests: 0, full: 0 }, daily: { band: null, answers: 0, practised: false }, status: "not_enough" },
  ],
};

// The session of a frame's history: its first questions answered, its own
// points and its speaking item beside the writing one.
function todayOf(history) {
  const { answered, practice, write, ...over } = KIT_HISTORIES[history].session;
  const items = TODAY_FR.items.map((item, i) => {
    if (i >= answered) return { ...item, answer: undefined };
    return item.answer ? item : { ...item, answer: { given: "", correct: i !== 5, expected: "", explanation: "" } };
  });
  const writing = TODAY_FR.practice.map((item) => (write ? { ...item, answer: { id: 4, status: write, given: "" } } : item));
  return { ...TODAY_FR, ...over, date: KIT_HISTORIES[history].home.date, items, practice: practice.length ? [...writing, ...practice] : [] };
}

export const coreRoutes = [
  { method: "get", path: "/core/today/", reply: () => (getKitHistory() ? todayOf(getKitHistory()) : TODAY_FR) },
  {
    method: "get",
    path: "/core/home/",
    reply: () => {
      if (getKitHistory()) return { ...HOME_FR, ...KIT_HISTORIES[getKitHistory()].home };
      return getKitMode() === "exam" ? { ...HOME_FR, readiness: HOME_EXAM_READINESS } : HOME_FR;
    },
  },
  { method: "get", path: "/core/followups/", reply: () => ({ followups: [], remaining: 10 }) },
  {
    method: "get",
    path: "/core/review/",
    reply: () => ({ due: 6, next_due_at: null, has_practised: true, open_review_id: null }),
  },
  {
    method: "get",
    path: "/core/interests/",
    reply: () => ({
      set: true,
      topics: TOPICS.map((topic) => ({ topic, picked: PICKED.includes(topic), weight: 1 })),
    }),
  },
  // The control bar draws the sky, so the frames never need the forecast.
  { method: "get", path: "/core/sky/", reply: () => ({ available: false }) },
];
