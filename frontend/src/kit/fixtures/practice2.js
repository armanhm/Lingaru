// The Practice 2 project's fixtures, for its frames in places/practice2.js.
// Made up, the fields the API sends.
import { WORDS } from "./learning";
import examSession from "./examSession.json";
import { EXAM_MODE_SIZE, EXAM_MODE_UNFINISHED } from "./examMode";

// 24 made-up words for the mini-games. 14 have a gender (the others are verbs,
// adjectives and adverbs). The first has 13 letters without its article, so the
// Word scramble frame shows a long word's tiles; word 4 has a long English
// meaning, so the Match pairs frame (6 pairs) shows a long card.
const word = (french, english, part_of_speech, gender) => ({
  french,
  english,
  part_of_speech,
  ...(gender ? { gender } : {}),
});
const GAME_WORDS = [
  word("le réfrigérateur", "fridge", "noun", "m"),
  word("la boulangerie", "bakery", "noun", "f"),
  word("emprunter", "to borrow", "verb"),
  word("le kiosque", "the little shop on the corner that sells newspapers", "noun", "m"),
  word("la fenêtre", "window", "noun", "f"),
  word("doucement", "gently", "adverb"),
  word("le pont", "bridge", "noun", "m"),
  word("la rivière", "river", "noun", "f"),
  word("traverser", "to cross", "verb"),
  word("le parapluie", "umbrella", "noun", "m"),
  word("la gare", "station", "noun", "f"),
  word("lointain", "distant", "adjective"),
  word("le marché", "market", "noun", "m"),
  word("la tarte", "tart", "noun", "f"),
  word("attendre", "to wait", "verb"),
  word("le salon", "living room", "noun", "m"),
  word("la cuisine", "kitchen", "noun", "f"),
  word("brillant", "bright", "adjective"),
  word("le voisin", "neighbour", "noun", "m"),
  word("la place", "square", "noun", "f"),
  word("ouvrir", "to open", "verb"),
  word("le jardin", "garden", "noun", "m"),
  word("la bibliothèque", "library", "noun", "f"),
  word("souvent", "often", "adverb"),
];

// With no count (or 1) the answer is the one word Today shows; with a count,
// the first `count` words (only the gendered ones with `gendered`).
function randomWords({ learner, params }) {
  const count = Number(params?.count);
  if (!count || count === 1) return WORDS[learner];
  const pool = params?.gendered ? GAME_WORDS.filter((w) => w.gender) : GAME_WORDS;
  return pool.slice(0, count);
}

// Exam prep: the four sections, Reading at an estimated B1 after two
// sessions, Listening at A2, Writing and Speaking not started. Reading,
// Listening and Writing have an exam mode; a listening test is running (Reprendre).
const examSection = (code, label, exercise_count, sessions_completed, estimated_cefr, best_score_pct, extra = {}) => ({
  code,
  label,
  exercise_count,
  sessions_completed,
  best_score_pct,
  estimated_cefr,
  exam_short_available: false,
  unfinished_exam: null,
  ...extra,
});
const examHub = () => ({
  sections: [
    examSection("CO", "Compréhension orale", 4, 1, "A2", 55, {
      exam_short_available: true, training_available: true,
      unfinished_exam: EXAM_MODE_UNFINISHED(),
      exam_mode: EXAM_MODE_SIZE.CO,
    }),
    examSection("CE", "Compréhension écrite", 6, 2, "B1", 72, { exam_short_available: true, training_available: true, exam_mode: EXAM_MODE_SIZE.CE }),
    examSection("EE", "Expression écrite", 3, 0, "", 0, { exam_short_available: true, training_available: true, last_training: { session_id: 99 }, exam_mode: EXAM_MODE_SIZE.EE }),
    examSection("EO", "Expression orale", 3, 0, "", 0),
  ],
});

// Three made-up exercises at the level asked for; the third has a long title,
// so a row shows how it wraps. A reading or listening session takes them all; a
// speaking one takes two and a writing one one, here with the first one done.
function examExercises({ params }) {
  const level = params?.level || "A1";
  const section = params?.section || "CE";
  const exercise = (id, title, question_count, time_limit_seconds, in_next_session = true) => ({
    id,
    title,
    section,
    cefr_level: level,
    time_limit_seconds,
    question_count,
    in_next_session,
  });
  if (section === "EE" || section === "EO") {
    return [
      exercise(311, "Un message pour Lucie", 0, 120, false),
      exercise(312, "Le parapluie perdu", 0, 90),
      exercise(313, "Une promenade au bord de la rivière avec les voisins du quartier", 0, 120, section === "EO"),
    ];
  }
  return [
    exercise(301, "Le samedi de Lucie", 3, 300),
    exercise(302, "Un avis du quartier", 1, 120),
    exercise(303, "La fête du quartier aura lieu dans le jardin de la bibliothèque municipale", 4, 480),
  ];
}

// The reading session's answers (examSession.json), by exercise and
// question: the right option and why. An exercise not here is writing or
// speaking, queued for grading as the backend does (202, pending).
const EXAM_ANSWERS = {
  "301-0": {
    correct_answer: "Elle va au marché de la place et achète du pain et des prunes",
    explanation: "Le texte dit qu'elle traverse le pont pour aller au marché de la place.",
  },
  "301-1": {
    correct_answer: "Parce que le ciel est gris depuis l'aube",
    explanation: "Il porte un grand parapluie, car le ciel est gris depuis l'aube.",
  },
  "302-0": {
    correct_answer: "Jeudi",
    explanation: "Les livres peuvent être rendus jeudi sans retard.",
  },
};

function examRespond({ body }) {
  const known = EXAM_ANSWERS[`${body?.exercise_id}-${body?.question_index ?? 0}`];
  if (!known) return { response_id: 9001, grading_status: "pending", poll_url: "/api/exam-prep/responses/9001/grading/" };
  const is_correct = body?.answer === known.correct_answer;
  return { is_correct, score: is_correct ? 1 : 0, max_score: 1, ai_feedback: "", question_index: body.question_index, ...known };
}

// A made-up grade for a writing answer (the kit's grade is the same for
// every response): five criteria, two corrections and the corrected text.
const EXAM_GRADING = {
  response_id: 9001,
  status: "done",
  score: 14,
  max_score: 20,
  grading: {
    score: 14,
    max_score: 20,
    grammar_score: 3,
    vocabulary_score: 3,
    coherence_score: 3,
    task_score: 4,
    spelling_score: 1,
    feedback_en: "A clear, friendly invitation that gives the day and the place. Watch the agreement of past participles.",
    errors: [
      { original: "je suis allé", corrected: "je suis allée", explanation: "The past participle agrees with Lucie." },
      { original: "à le jardin", corrected: "au jardin", explanation: "À and le join into au." },
    ],
    corrected_text:
      "Salut Malik,\n\nDimanche prochain, la fête du quartier aura lieu au jardin de la bibliothèque. Je suis allée voir le parc hier : il est prêt. Viens avec des chaises si tu peux !\n\nÀ dimanche,\nLucie",
  },
};

// The end of a session: two of three right, an estimated B1, some XP.
const EXAM_COMPLETE = {
  id: 41,
  section: "CE",
  cefr_level: "B1",
  mode: "practice",
  score: 2,
  max_score: 3,
  percentage: 66.7,
  cefr_estimate: "B1",
  started_at: "2026-12-18T09:00:00Z",
  completed_at: "2026-12-18T09:12:00Z",
  xp_earned: 20,
};

// The games hub's last results: five games played at different times (an
// hour, a day, three days and over a week ago, so each way of saying when
// shows), Match pairs with its moves, Listening not played yet.
const ago = (hours) => new Date(Date.now() - hours * 3600 * 1000).toISOString();
const MINI_GAME_RESULTS = () => ({
  results: {
    word_scramble: { score: 7, total: 10, played_at: ago(26) },
    // Not a perfect round: 6 pairs in 14 moves (score 6 of 12, no bonus left).
    match_pairs: { score: 6, total: 12, moves: 14, played_at: ago(74) },
    gender_snap: { score: 8, total: 10, played_at: ago(1.5) },
    speed_round: { score: 9, total: 12, played_at: ago(24 * 9) },
    missing_letter: { score: 5, total: 8, played_at: ago(26) },
  },
});

export const practice2Routes = [
  { method: "get", path: "/gamification/mini-game/results/", reply: MINI_GAME_RESULTS },
  { method: "get", path: "/content/vocabulary/random/", reply: randomWords },
  { method: "post", path: "/gamification/mini-game/score/", reply: () => ({ xp_earned: 12 }) },
  { method: "get", path: "/exam-prep/hub/", reply: examHub },
  { method: "get", path: "/exam-prep/exercises/", reply: examExercises },
  { method: "post", path: "/exam-prep/sessions/start/", reply: () => examSession },
  { method: "post", path: /^\/exam-prep\/sessions\/\d+\/respond\/$/, reply: examRespond },
  { method: "get", path: /^\/exam-prep\/responses\/\d+\/grading\/$/, reply: () => EXAM_GRADING },
  { method: "post", path: /^\/exam-prep\/sessions\/\d+\/complete\/$/, reply: () => EXAM_COMPLETE },
];
