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

// The words the learner has saved already, folded as the backend folds them.
const SAVED = new Set(["le panier", "the basket"]);
const fold = (word) => String(word || "").normalize("NFC").replace(/\u2019/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
// `words` arrive as a repeated parameter (URLSearchParams), or as a plain list.
const askedWords = (params) =>
  typeof params?.getAll === "function" ? params.getAll("words") : [].concat(params?.words || []);

export const readRoutes = [
  { method: "get", path: "/content/lessons/12/", reply: () => LESSON },
  { method: "get", path: "/progress/srs/cards/saved/", reply: ({ params }) => ({ saved: askedWords(params).filter((w) => SAVED.has(fold(w))) }) },
  { method: "post", path: "/progress/srs/cards/", reply: () => ({ id: 1, saved: true, created: true }) },
];
