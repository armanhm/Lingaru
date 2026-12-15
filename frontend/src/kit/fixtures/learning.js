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

// One made-up news article (/news/7), so the Reading pattern can be checked
// in a frame: its vocabulary and expressions occur in the text, so words are
// marked. A learner of English reads the same article the other way round.
const ARTICLE_FR =
  "À Lyon, une bibliothèque de quartier reste ouverte jusqu'à deux heures du matin pendant l'hiver. " +
  "Les étudiants viennent y réviser au chaud, et des familles passent après le dîner pour emprunter des livres.\n\n" +
  "« Le soir, c'est plus calme, on se concentre mieux », explique Camille, une habituée. " +
  "La mairie veut maintenant essayer la même idée dans deux autres quartiers, et elle a le vent en poupe.";
const ARTICLE_EN =
  "In Lyon, a neighbourhood library stays open until two in the morning during the winter. " +
  "Students come to revise in the warm, and families drop by after dinner to borrow books.\n\n" +
  "\"In the evening it is quieter, you focus better,\" says Camille, a regular. " +
  "The town hall now wants to try the same idea in two other neighbourhoods, and it has the wind in its sails.";
const NEWS_ARTICLE = {
  id: 7,
  title: "Une bibliothèque ouverte toute la nuit",
  summary: "A Lyon library stays open late in winter.",
  topic: "society",
  level: "B1",
  read_minutes: 3,
  generated_at: "2026-12-14T08:00:00Z",
  source_name: "La Gazette des Pentes",
  source_url: "",
  article_fr: ARTICLE_FR,
  article_en: ARTICLE_EN,
  seen: true,
  interacted: true,
  vocabulary: [
    { french: "réviser", english: "revise", pos: "verbe", example_fr: "Je révise mes verbes le soir." },
    { french: "emprunter", english: "borrow", pos: "verbe", example_fr: "Tu peux emprunter mon livre." },
    { french: "une habituée", english: "a regular", pos: "nom", example_fr: "C'est une habituée du café." },
    { french: "la mairie", english: "the town hall", pos: "nom", example_fr: "La mairie ouvre à neuf heures." },
  ],
  expressions: [
    { fr: "le vent en poupe", en: "the wind in its sails", note: "To be doing well." },
    { fr: "au chaud", en: "in the warm", note: "Somewhere warm and cosy." },
  ],
  grammar_points: [
    { title: "Le pronom y", explanation: "Y remplace un lieu déjà nommé.", example_fr: "Les étudiants viennent y réviser." },
  ],
};

// Grammar (/grammar), so the Library pattern can be checked in a frame:
// mastery is 0 to 100 as the API sends it, every status shows once.
const grammarTopic = (id, slug, title, category, status, mastery, cefr_level = "B1") => ({
  id, slug, title, summary: "", cefr_level, formula: "", drill_count: 8, mastery, status,
  category_slug: category.slug, category_name: category.name, category_icon: "",
});
const TENSES = { slug: "temps", name: "Les temps" };
const PRONOUNS = { slug: "pronoms", name: "Les pronoms" };
const MOODS = { slug: "modes", name: "Les modes" };
const GRAMMAR_TOPICS = [
  grammarTopic(1, "passer-etre-avoir", "Passer avec être ou avoir", TENSES, "mastered", 92),
  grammarTopic(2, "plus-que-parfait", "Le plus-que-parfait", TENSES, "not_started", 0),
  grammarTopic(3, "imparfait-passe-compose", "L'imparfait ou le passé composé", TENSES, "learning", 38),
  grammarTopic(4, "pronoms-y-en", "Les pronoms y et en", PRONOUNS, "practiced", 64),
  grammarTopic(5, "pronoms-relatifs", "Les pronoms relatifs dont et où", PRONOUNS, "not_started", 0, "B2"),
  grammarTopic(6, "subjonctif-present", "Le subjonctif présent", MOODS, "learning", 45),
  grammarTopic(7, "conditionnel", "Le conditionnel présent", MOODS, "practiced", 71),
  grammarTopic(8, "adverbes-ment", "Les adverbes en -ment", MOODS, "learning", 25, "A2"),
];
const grammarCategory = (id, category) => {
  const topics = GRAMMAR_TOPICS.filter((tp) => tp.category_slug === category.slug);
  return {
    id, name: category.name, slug: category.slug, icon: "",
    topic_count: topics.length,
    mastered_count: topics.filter((tp) => tp.status === "mastered").length,
    avg_mastery: 0,
  };
};
const GRAMMAR_HUB = {
  categories: [grammarCategory(1, TENSES), grammarCategory(2, PRONOUNS), grammarCategory(3, MOODS)],
  recommended_topic: GRAMMAR_TOPICS[5],
  total_topics: GRAMMAR_TOPICS.length,
  total_mastered: 1,
  due_for_review: 3,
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
  { method: "get", path: /^\/news\/\d+\/$/, reply: () => NEWS_ARTICLE },
  { method: "post", path: /^\/news\/\d+\/interact\/$/, reply: () => ({}) },
  { method: "get", path: "/grammar/hub/", reply: () => GRAMMAR_HUB },
  { method: "get", path: "/grammar/topics/", reply: () => GRAMMAR_TOPICS },
  // One made-up agent, so /agents/<slug> can be checked in a frame (the
  // composer above the menu).
  { method: "get", path: /^\/agents\/[^/]+\/$/, reply: () => AGENT },
  { method: "post", path: /^\/agents\/[^/]+\/start\/$/, reply: () => ({ conversation_id: 1 }) },
  { method: "get", path: /^\/agents\/[^/]+\/runs\/$/, reply: () => [] },
];
