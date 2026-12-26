// The replies the Read place's frames need (kit/places/read.js).

// One made-up lesson (/lesson/12), so the Reading pattern can be checked on
// a lesson: its vocabulary occurs in the reading text, so words are marked,
// and one of them ("le panier") is already saved. A learner of English reads
// the English text, its English words marked.
const vocab = (id, french, english, gender, part_of_speech, pronunciation, example_sentence) => ({
  id, french, english, gender, part_of_speech, pronunciation, example_sentence,
});
const LESSON = {
  id: 12,
  title: "Au marché du samedi",
  description: "",
  type: "text",
  language: "fr",
  topic: { id: 4, name_fr: "Les courses", name_en: "Shopping" },
  video: null,
  vocabulary: [
    vocab(1, "le marché", "the market", "masculin", "nom", "maʁ.ʃe", "Camille fait ses courses au marché le samedi."),
    vocab(2, "le panier", "the basket", "masculin", "nom", "pa.nje", "Son panier est plein de légumes."),
    vocab(3, "frais", "fresh", "", "adjectif", "fʁɛ", "Ces fraises sont très fraîches."),
    vocab(4, "goûter", "to taste", "", "verbe", "ɡu.te", "Tu veux goûter ce fromage ?"),
    vocab(5, "la vendeuse", "the stallholder", "féminin", "nom", "vɑ̃.døz", "La vendeuse rend la monnaie."),
    vocab(6, "lourd", "heavy", "", "adjectif", "luʁ", "Ce sac est trop lourd pour moi."),
  ],
  grammar_rules: [
    {
      id: 21,
      title: "L'article partitif",
      explanation: "On l'emploie pour une quantité qu'on ne compte pas : **du** pain, **de la** confiture, **des** légumes.",
      formula: "de + le = du",
      examples: ["Elle achète du fromage.", "Tu prends de la salade ?"],
      exceptions: ["Après une négation, on dit de : je ne prends pas de pain."],
    },
  ],
  reading_texts: [
    {
      id: 31,
      title: "Un samedi matin",
      content_fr:
        "Le samedi matin, Camille traverse le marché de son quartier. Dans le panier, elle met des légumes frais " +
        "et une baguette encore chaude.\n\n" +
        "« Tu veux goûter les fraises ? » demande la vendeuse. Camille dit oui, et le panier devient vite trop lourd.",
      content_en:
        "On Saturday morning, Camille walks through the market in her neighbourhood. In the basket, she puts fresh " +
        "vegetables and a baguette that is still warm.\n\n" +
        "\"Do you want to taste the strawberries?\" asks the stallholder. Camille says yes, and the basket soon gets too heavy.",
    },
  ],
  questions: [
    { id: 41, type: "mcq", prompt: "Où va Camille le samedi matin ?" },
    { id: 42, type: "mcq", prompt: "Que met-elle dans son panier ?" },
    { id: 43, type: "mcq", prompt: "Qui lui propose des fraises ?" },
  ],
};

// A made-up front page (/news): a lead with its summary, three stories
// beside it and three below, one of them read and one in today's session.
// A chosen topic keeps only its stories.
const story = (id, title, topic, extra = {}) => ({
  id, title, topic, summary: "", read_minutes: 3, seen: false, in_today_session: false, ...extra,
});
const FRONT_PAGE = [
  story(41, "Lyon ouvre une bibliothèque la nuit pendant l'hiver", "society", {
    summary: "Les étudiants y révisent au chaud jusqu'à deux heures du matin.",
    read_minutes: 4,
  }),
  story(42, "Le vélo gagne encore du terrain à Bordeaux", "environ", { in_today_session: true }),
  story(43, "Un petit festival de jazz remplit les places de Nantes", "culture"),
  story(44, "Les boulangers testent une baguette à la farine locale", "economy", { seen: true }),
  story(45, "Une équipe de lycéens construit un satellite", "science"),
  story(46, "Le club de Rennes gagne sous la pluie", "sports"),
  story(47, "Une appli aide à trouver un jardin partagé", "tech"),
];
const frontPage = (topic) => {
  const results = topic ? FRONT_PAGE.filter((a) => a.topic === topic) : FRONT_PAGE;
  return { count: results.length, next: null, previous: null, results, topics: [] };
};

// A made-up topic (/topics/4), the lesson's own: six lessons of every type,
// two of them done (not the first two in a row), so the continue card leads
// to the second. Some titles are long, so the tiles show their shared height.
const TOPIC = {
  id: 4,
  name_fr: "Les courses",
  name_en: "Shopping",
  description: "Words for the market, the bakery and the supermarket: buying, asking a price and paying.",
  difficulty_level: 2,
  lessons: [
    { id: 11, title: "Les commerces du quartier", type: "vocab" },
    { id: 12, title: "Au marché du samedi", type: "text" },
    { id: 13, title: "L'article partitif : du, de la, des", type: "grammar" },
    { id: 14, title: "Combien ça coûte ?", type: "vocab" },
    { id: 15, title: "Demander poliment : je voudrais, est-ce que je pourrais avoir", type: "grammar" },
    { id: 16, title: "Une liste de courses", type: "text" },
  ],
};

// Made-up Our notes (/our-notes/review/3): six notes in the list, the
// third opened, with words of every shape (a definition and an example, a
// definition only, a long example) so the card can be checked.
const NOTE_LIST = [
  { id: 1, note_number: 1, date: "2026-10-05", title: "First week", word_count: 4 },
  { id: 2, note_number: 2, date: "2026-10-12", title: "", word_count: 3 },
  { id: 3, note_number: 3, date: "2026-10-19", title: "Small talk at work", word_count: 5 },
  { id: 4, note_number: 4, date: "2026-10-26", title: "Phrasal verbs", word_count: 6 },
  { id: 5, note_number: 5, date: "2026-11-02", title: "", word_count: 4 },
  { id: 6, note_number: 6, date: "2026-11-09", title: "At the station", word_count: 5 },
];
const noteWord = (id, word, definition, example = "") => ({ id, word, definition, example, order: id });
const NOTE_3 = {
  id: 3,
  note_number: 3,
  date: "2026-10-19",
  title: "Small talk at work",
  words: [
    noteWord(31, "to catch up", "to talk with someone you have not seen for a while", "Let's catch up over coffee on Friday."),
    noteWord(32, "a heads-up", "a warning that something is about to happen", "Thanks for the heads-up about the meeting."),
    noteWord(33, "swamped", "very busy, with too much to do"),
    noteWord(34, "to touch base", "to make brief contact with someone", "I will touch base with Priya before lunch."),
    noteWord(
      35,
      "out of the loop",
      "not told about something that others know",
      "Nobody told Malik the meeting had moved to Thursday afternoon, so he was completely out of the loop.",
    ),
  ],
};

// The words the learner has saved already, folded as the backend folds them.
const SAVED = new Set(["le panier", "the basket"]);
const fold = (word) => String(word || "").normalize("NFC").replace(/\u2019/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
// `words` arrive as a repeated parameter (URLSearchParams), or as a plain list.
const askedWords = (params) =>
  typeof params?.getAll === "function" ? params.getAll("words") : [].concat(params?.words || []);

export const readRoutes = [
  { method: "get", path: "/news/", reply: ({ params }) => frontPage(params?.topic) },
  { method: "get", path: "/content/lessons/12/", reply: () => LESSON },
  { method: "get", path: "/content/topics/4/", reply: () => TOPIC },
  { method: "get", path: "/progress/topics/4/", reply: () => ({ topic_id: 4, total_lessons: 6, completed_lessons: 2, completed_lesson_ids: [11, 13] }) },
  { method: "get", path: "/notes/", reply: () => NOTE_LIST },
  { method: "get", path: "/notes/3/", reply: () => NOTE_3 },
  { method: "get", path: "/progress/srs/cards/saved/", reply: ({ params }) => ({ saved: askedWords(params).filter((w) => SAVED.has(fold(w))) }) },
  { method: "post", path: "/progress/srs/cards/", reply: () => ({ id: 1, saved: true, created: true }) },
];
