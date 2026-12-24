import { LEARNERS } from "./users";

// The replies the You place's frames need (kit/places/you.js), for Camille,
// learning French. Made-up words, notes and mistakes only.

function isoDate(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// The Mondays of the last eight weeks, oldest first, this week last.
function weekStarts() {
  const monday = new Date();
  monday.setHours(12, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return Array.from({ length: 8 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(d.getDate() - 7 * (7 - i));
    return isoDate(d);
  });
}

// The exam date of the signed-in learner (users.js), so the report and
// Progress count down to the same day.
function weeksLeft(examDate) {
  const [y, m, d] = examDate.split("-").map(Number);
  const days = Math.round((new Date(y, m - 1, d) - new Date(new Date().toDateString())) / 86400000);
  return { weeks: Math.max(0, Math.floor(days / 7)), passed: days < 0 };
}

const section = (skill, exam, daily, status) => ({ skill, exam, daily, status });

// Behind on writing and speaking, one week without enough answers in the
// came-back series, and the strongest and weakest points.
function report() {
  const examDate = LEARNERS.fr.tcf_exam_date;
  const rates = [0.34, 0.31, null, 0.27, 0.22, 0.2, 0.16, 0.13];
  return {
    target: { nclc: 7, band: "B2", upper_of_band: false, next_band: "C1" },
    exam_date: examDate,
    weeks_left: weeksLeft(examDate),
    overall: { status: "behind", sections: ["writing", "speaking"] },
    sections: [
      section("listening", { band: "B2", below: false, confirmed: true, tests: 4, full: 0 }, { band: "B2", answers: 186, practised: true }, "at_target"),
      section("reading", { band: "B2", below: false, confirmed: true, tests: 5, full: 0 }, { band: null, answers: 11, practised: true }, "at_target"),
      section("writing", { band: "B1", below: false, confirmed: true, tests: 3, full: 1 }, { band: "B1", answers: 42, practised: true }, "below_target"),
      section("speaking", { band: null, below: false, confirmed: false, tests: 1, full: 0 }, { band: null, answers: 0, practised: false }, "not_enough"),
    ],
    came_back: {
      weeks: weekStarts().map((start, i) => ({ start, rate: rates[i], answers: rates[i] == null ? 3 : 14 + i })),
      enough: true,
    },
    points: {
      strongest: [
        { key: "grammar.articles-partitifs", label: "les articles partitifs" },
        { key: "word.emprunter", label: "emprunter" },
      ],
      weakest: [
        { key: "grammar.passe-compose-etre", label: "le passé composé avec être" },
        { key: "grammar.subjonctif-present", label: "le subjonctif présent" },
      ],
      enough: true,
    },
  };
}

const point = (key, kind, label_fr, label_en, mistakes, right) => ({
  point: { key, kind, label_fr, label_en, cefr_level: "B1" },
  mistakes,
  correct_since_last_mistake: right,
  last_mistake: null,
});

const BY_POINT = {
  days: 30,
  total_mistakes: 12,
  untagged_mistakes: 1,
  points: [
    point("grammar.passe-compose-etre", "grammar", "le passé composé avec être", "passé composé with être", 5, 2),
    point("grammar.genre-eme", "grammar", "le genre des noms en -ème", "gender of nouns in -ème", 3, 0),
    point("word.bibliotheque", "word", "la bibliothèque", "the library", 2, 1),
    point("trap.en-au-pays", "trap", "en ou au devant un pays", "en or au before a country", 1, 0),
  ],
};

const mistake = (id, question_prompt, user_answer, correct_answer, mistake_type, reviewed = false) => ({
  id,
  question_prompt,
  user_answer,
  correct_answer,
  mistake_type,
  reviewed,
});

// The journal: five open, two reviewed. One came from a chat correction:
// no question, and a type the page files under "Other".
export const MISTAKES = [
  mistake(31, "Complète : ___ voiture de Zélie est rouge.", "Le", "La", "gender"),
  mistake(32, "Écris au passé composé : elles (partir) hier soir.", "elles ont parti", "elles sont parties", "conjugation"),
  mistake(
    33,
    null,
    "Hier, je suis allé au marché et j'ai acheté des pain frais pour toute la semaine.",
    "Hier, je suis allé au marché et j'ai acheté du pain frais pour toute la semaine.",
    "other",
  ),
  mistake(34, "Complète : Je pars ___ Canada cet été.", "en", "au", "preposition"),
  mistake(35, "Écris le mot : a library", "bibliotèque", "bibliothèque", "spelling", true),
  mistake(36, "Conjugue au présent : nous (manger)", "nous mangons", "nous mangeons", "conjugation", true),
  mistake(37, "Complète : ___ problème est réglé.", "La", "Le", "gender"),
];

// `type` and `reviewed` ("true" or "false") filter; `count` is the open ones
// among the type's, as Progress reads it with reviewed=false.
function mistakes({ params }) {
  let results = MISTAKES;
  if (params.type) results = results.filter((m) => m.mistake_type === params.type);
  const open = results.filter((m) => !m.reviewed).length;
  if (params.reviewed !== undefined && params.reviewed !== "") {
    const reviewed = String(params.reviewed) === "true";
    results = results.filter((m) => m.reviewed === reviewed);
  }
  return { count: open, results };
}

const ago = (minutes) => new Date(Date.now() - minutes * 60 * 1000).toISOString();

const SHARED_BODY = [
  "## Avec avoir",
  "",
  "Le participe passé ne s'accorde **pas** avec le sujet.",
  "",
  "- J'ai **mangé** une pomme.",
  "- Elles ont **chanté** toute la soirée.",
  "",
  "## Le complément placé avant",
  "",
  "Quand le complément d'objet direct est placé **avant** le verbe, le participe s'accorde avec lui :",
  "",
  "> La pomme que j'ai **mangée** était sucrée.",
].join("\n");

// The list: five notes of varied length, one shared (12, also the editor's
// and the shared page's), one favourite, one with a long title and one
// without a preview.
export const MY_NOTES = [
  {
    id: 12,
    title: "Le participe passé avec avoir",
    kind: "grammar",
    language: "fr",
    is_favorite: false,
    is_public: true,
    tags: ["participe", "b1"],
    body_preview: "Le participe passé ne s'accorde pas avec le sujet. Quand le complément est placé avant le verbe, il s'accorde avec lui.",
    updated_at: ago(40),
  },
  {
    id: 14,
    title: "Au café",
    kind: "dialog",
    language: "fr",
    is_favorite: true,
    is_public: false,
    tags: ["oral", "café"],
    body_preview: "Un crème et un croissant, s'il vous plaît.",
    updated_at: ago(60 * 26),
  },
  {
    id: 15,
    title: "Les mots du marché du samedi matin, rue des Lilas, avec les prix et les quantités",
    kind: "vocabulary",
    language: "fr",
    is_favorite: false,
    is_public: false,
    tags: ["marché", "courses", "quantités", "b1"],
    body_preview: "une botte de radis, un kilo de pommes, une barquette de fraises, une tranche de jambon, un pot de miel",
    updated_at: ago(60 * 24 * 4),
  },
  {
    id: 16,
    title: "Idées pour la lettre au propriétaire",
    kind: "writing",
    language: "fr",
    is_favorite: false,
    is_public: false,
    tags: [],
    body_preview: "",
    updated_at: ago(60 * 24 * 9),
  },
  {
    id: 17,
    title: "Podcast : la nuit des bibliothèques",
    kind: "listening",
    language: "fr",
    is_favorite: false,
    is_public: false,
    tags: ["écoute"],
    body_preview: "Les bibliothèques de Lyon restent ouvertes jusqu'à deux heures du matin en hiver.",
    updated_at: ago(60 * 24 * 21),
  },
];

const NOTE_12 = { ...MY_NOTES[0], body_markdown: SHARED_BODY };

export const youRoutes = [
  { method: "get", path: "/core/report/", reply: report },
  { method: "get", path: "/core/mistakes/by-point/", reply: () => BY_POINT },
  { method: "get", path: "/progress/mistakes/", reply: mistakes },
  { method: "get", path: "/my-notes/", reply: () => MY_NOTES },
  { method: "get", path: "/my-notes/12/", reply: () => NOTE_12 },
  { method: "patch", path: "/my-notes/12/", reply: ({ body }) => ({ ...NOTE_12, ...body, updated_at: ago(0) }) },
  { method: "get", path: "/my-notes/public/12/", reply: () => ({ ...NOTE_12, owner_username: "camille" }) },
];
