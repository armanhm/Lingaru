// The exam mode frames' fixtures (places/examMode.js): a reading test in
// progress (session 91), a listening test not yet played (92), a finished
// one for the review (93), a paused reading test (94), a writing test on its
// third task (95) and a marked full writing test (96). The start screens
// read Practice 2's hub reply. Made up, the fields the API sends. They sit before
// Practice 2's replies, so their ids answer here and every other session id
// still reaches the practice replies.
import { countWords } from "../../components/exam/wordCount";
import examSession from "./examSession.json";
// A copy of the task 3 help and of one tip in data/exam_training_fr.json.
import trainingHelp from "./trainingHelp.json";

const CE_EXERCISES = examSession.exercises.filter((ex) => ex.id === 301 || ex.id === 302);

// The kit's recording: an address the kit's own screenshots intercept (the
// kit has no audio files), so in a plain browser the play button offers a retry.
const AUDIO_URL = "https://kit.example/listening/au-marche.wav";

const choose = (prompt, options) => ({ prompt, options });
const CO_EXERCISES = [
  {
    id: 401,
    title: "Au marché",
    section: "CO",
    cefr_level: "A2",
    instructions_fr: "Écoute le dialogue, puis réponds aux questions.",
    content: {
      audio_url: AUDIO_URL,
      questions: [
        choose("Que veut acheter la cliente ?", ["Des pommes", "Des poires", "Du pain", "Du fromage"]),
        choose("Combien coûte le kilo ?", ["Deux euros", "Trois euros", "Quatre euros", "Cinq euros"]),
        choose("Que propose le marchand ?", [
          "De goûter une pomme avant d'acheter",
          "De livrer les fruits à la maison",
          "De garder le panier jusqu'au soir",
          "De payer plus tard",
        ]),
      ],
    },
  },
  {
    id: 402,
    title: "Un message sur le répondeur",
    section: "CO",
    cefr_level: "B1",
    instructions_fr: "Écoute le message, puis réponds aux questions.",
    content: {
      audio_url: AUDIO_URL,
      questions: [
        choose("Pourquoi Malik appelle-t-il ?", [
          "Pour changer l'heure du rendez-vous",
          "Pour annuler le dîner",
          "Pour demander une adresse",
          "Pour proposer un voyage",
        ]),
        choose("Quand la fête a-t-elle lieu ?", ["Samedi", "Dimanche", "Lundi", "Vendredi"]),
      ],
    },
  },
];

const drawnOf = (exercises, perExercise) =>
  exercises.flatMap((ex, i) => Array.from({ length: perExercise[i] }, (_, q) => ({ exercise_id: ex.id, question_index: q })));
const CE_DRAWN = [
  { exercise_id: 301, question_index: 0 },
  { exercise_id: 301, question_index: 1 },
  { exercise_id: 302, question_index: 0 },
];
const CO_DRAWN = drawnOf(CO_EXERCISES, [3, 2]);

// The deadline is read at answer time, so the clock in the frame always has
// minutes left: 11 min on the reading test, 17 on the listening one.
function body(id, minutes) {
  const reading = id === 91;
  const now = Date.now();
  return {
    session_id: id,
    section: reading ? "CE" : "CO",
    kind: "exam_short",
    deadline_at: new Date(now + minutes * 60000).toISOString(),
    server_now: new Date(now).toISOString(),
    position: reading ? 1 : 0,
    drawn: reading ? CE_DRAWN : CO_DRAWN,
    exercises: reading ? CE_EXERCISES : CO_EXERCISES,
    answers: reading ? { "301:0": "Elle va au marché de la place et achète du pain et des prunes" } : {},
  };
}

// The review of a finished mixed test: right, wrong and unanswered shown.
const row = (exercise_id, question_index, prompt, options, user_answer, correct_answer, explanation) => ({
  exercise_id,
  question_index,
  prompt,
  options,
  user_answer,
  correct_answer,
  explanation,
  is_correct: user_answer === correct_answer,
});
const q301 = examSession.exercises[0].content.questions;
const RESULT = {
  score: 2,
  max_score: 4,
  percentage: 50,
  cefr_estimate: "A2",
  time_used_seconds: 512,
  xp_earned: 0,
  review: [
    row(301, 0, q301[0].prompt, q301[0].options, q301[0].options[0], q301[0].options[0], "Le texte dit qu'elle traverse le pont pour aller au marché de la place."),
    row(301, 1, q301[1].prompt, q301[1].options, q301[1].options[0], q301[1].options[1], "Il porte un grand parapluie, car le ciel est gris depuis l'aube."),
    row(302, 0, "Quand peut-on rendre les livres sans retard ?", ["Lundi", "Mardi", "Jeudi", "Samedi"], "Jeudi", "Jeudi", "Les livres peuvent être rendus jeudi sans retard."),
    row(302, 1, "Où se trouve la bibliothèque ?", ["Près de la gare", "Sur la place", "Derrière le marché", "Près du pont"], "", "Sur la place", "Elle est sur la place, à côté du marché."),
  ],
  documents: [
    {
      exercise_id: 301,
      title: "Le samedi de Lucie",
      section: "CE",
      text_fr: examSession.exercises[0].content.text_fr,
      text_en: "On Saturday morning, Lucie crosses the bridge to the market on the square. She buys bread at the corner bakery and a few plums for the evening tart.",
    },
    {
      exercise_id: 302,
      title: "Un avis du quartier",
      section: "CE",
      text_fr: "La bibliothèque est sur la place, à côté du marché. Les livres peuvent être rendus jeudi sans retard.",
      text_en: "The library is on the square, next to the market. Books can be returned on Thursday without a late fee.",
    },
  ],
};

// Session 94 is the reading test, paused with 11 minutes left: its clock
// stands still on what the server says (the keys of the API's clock).
function pausedBody() {
  const now = Date.now();
  const at = (seconds) => new Date(now + seconds * 1000).toISOString();
  return {
    ...body(91, 11),
    session_id: 94,
    timed: true,
    paused: true,
    paused_at: at(-60),
    started_at: at(-270),
    deadline_at: at(600),
    server_now: at(0),
    pause_count: 1,
    remaining_seconds: 660,
    elapsed_seconds: 210,
  };
}

// The writing tasks. A prompt is exam content: it says "vous", as the TCF does.
const writingTask = (id, task_number, word_min, word_max, title, prompt_fr, documents = []) => ({
  id,
  title,
  task_number,
  word_min,
  word_max,
  prompt_fr,
  documents,
});
const WRITING_TASKS = [
  writingTask(
    501,
    1,
    60,
    120,
    "Un message à une voisine",
    "Votre voisine Lucie vous demande de garder son chat. Répondez-lui : acceptez, dites quand vous pouvez venir et posez une question.",
  ),
  writingTask(
    502,
    2,
    120,
    150,
    "La fête du quartier",
    "Vous avez participé à la fête de votre quartier. Racontez-la sur un forum et dites ce que vous en avez pensé.",
  ),
  writingTask(
    503,
    3,
    120,
    180,
    "Le vélo en ville",
    "Comparez les points de vue des deux documents, puis donnez votre opinion : faut-il fermer le centre-ville aux voitures ?",
    [
      {
        title: "Une commerçante",
        text: "Depuis que la rue est fermée aux voitures, mes clients les plus âgés viennent moins souvent. Ils ne peuvent plus se garer près de la boutique.",
      },
      {
        title: "Un habitant",
        text: "Sans les voitures, on entend enfin les oiseaux. Les enfants vont à l'école à vélo et la terrasse du café est toujours pleine.",
      },
    ],
  ),
];
const DRAFT_3 =
  "Les deux documents parlent du centre-ville sans voitures. La commerçante pense que ses clients âgés viennent moins, " +
  "alors que l'habitant apprécie le calme et la sécurité des enfants. À mon avis, il faut fermer le centre aux voitures, " +
  "mais garder quelques places près des commerces pour les personnes qui marchent difficilement.";

// Session 95 is a one-task writing test (task 3) with a text under way.
function writingBody(minutes = 21) {
  const now = Date.now();
  return {
    session_id: 95,
    section: "EE",
    kind: "exam_short",
    timed: true,
    paused: false,
    deadline_at: new Date(now + minutes * 60000).toISOString(),
    server_now: new Date(now).toISOString(),
    position: 0,
    drawn: [{ exercise_id: 503, question_index: 0 }],
    exercises: [WRITING_TASKS[2]],
    drafts: { 503: { text: DRAFT_3, seq: 3 } },
  };
}

// Session 96 is a marked full test: two tasks graded, the third left empty.
const marked = (task, response_id, text, grading) => ({
  ...task,
  exercise_id: task.id,
  response_id,
  text,
  word_count: countWords(text),
  grading_status: "done",
  grading,
  stalled: false,
});
const grade = (score, scores, [feedback_en, feedback_fr], errors, corrected_text) => ({
  score,
  max_score: 20,
  grammar_score: scores[0],
  vocabulary_score: scores[1],
  coherence_score: scores[2],
  task_score: scores[3],
  spelling_score: scores[4],
  feedback_en,
  feedback_fr,
  errors,
  corrected_text,
});
const TEXT_1 =
  "Bonjour Lucie, je peux garder ton chat avec plaisir. Je viens chaque soir après le travail, vers dix-huit heures. " +
  "Je donne à manger à lui et je change l'eau. Où est-ce que tu ranges les croquettes ? Bonnes vacances et à bientôt. " +
  "Tu peux me laisser la clé chez le gardien vendredi matin si tu veux. Dis-moi si ça te va. Camille";
const TEXT_2 =
  "Samedi dernier, je suis allé à la fête de mon quartier. Il y avait de la musique, des stands et un grand repas dans " +
  "le jardin. J'ai rencontré mes voisins et nous avons parlé toute la soirée. Les enfants ont joué près de la fontaine " +
  "pendant que les adultes préparaient les tables. Vers minuit, un groupe a chanté des chansons que tout le monde " +
  "connaissait. J'ai beaucoup aimé cette ambiance, parce que dans une grande ville on ne connaît pas souvent les gens " +
  "qui habitent à côté. Le seul problème était le bruit pour les personnes qui voulaient dormir. L'année prochaine, " +
  "je voudrais aider à organiser la fête et proposer un atelier de cuisine pour les familles. Je recommande à tout le " +
  "monde de venir, même pour une heure seulement.";
const WRITING_RESULT = {
  section: "EE",
  kind: "exam_full",
  score: 8.3,
  max_score: 20,
  percentage: 41.5,
  cefr_estimate: "A1",
  time_used_seconds: 2860,
  timed: true,
  pause_count: 1,
  status: "done",
  xp_earned: 0,
  tasks: [
    marked(
      WRITING_TASKS[0],
      601,
      TEXT_1,
      grade(
        13,
        [12, 13, 14, 14, 12],
        [
          "Clear and friendly, and every point asked for is there. Watch the place of the object pronoun.",
          "Clair et amical, et chaque point demandé y est. Attention à la place du pronom complément.",
        ],
        [{ original: "Je donne à manger à lui", corrected: "Je lui donne à manger", explanation: "The pronoun goes before the verb." }],
        TEXT_1.replace("Je donne à manger à lui", "Je lui donne à manger"),
      ),
    ),
    marked(
      WRITING_TASKS[1],
      602,
      TEXT_2,
      grade(
        12,
        [12, 11, 13, 12, 13],
        [
          "A well ordered account with an opinion at the end. Try more varied words for what you felt.",
          "Un récit bien ordonné, avec un avis à la fin. Essaie des mots plus variés pour dire ce que tu as ressenti.",
        ],
        [],
        TEXT_2,
      ),
    ),
    marked(WRITING_TASKS[2], 603, "", { score: 0, max_score: 20, empty: true }),
  ],
};

// Session 97 is a writing training on task 3, with the app's own help and the same
// text under way; "Je bloque" answers with two ideas.
const trainingBody = () => ({
  session_id: 97,
  section: "EE",
  kind: "training",
  exercises: [{ ...WRITING_TASKS[2], help: trainingHelp.task3 }],
  drafts: { 503: { text: DRAFT_3, seq: 3 } },
});
const TRAINING_RESULT = {
  ...WRITING_RESULT,
  kind: "training",
  score: 13,
  cefr_estimate: "",
  timed: false,
  tasks: [{ ...WRITING_RESULT.tasks[0] }],
};
const NUDGE = {
  ideas: [
    "Dis pourquoi les enfants sont plus en sécurité.",
    "Donne l'exemple d'une ville que tu connais.",
  ],
  sentence: null,
};

// A reading training: the practice session with a tip for each question.
const readingTraining = {
  ...examSession,
  session_id: 98,
  kind: "training",
  exercises: examSession.exercises.map((ex) => ({
    ...ex,
    content: {
      ...ex.content,
      questions: ex.content.questions.map((q) => ({ ...q, tip: trainingHelp.tip })),
    },
  })),
};

// Each kit session has its own routes: a reply gets the body, not the path.
const forSession = (id, method, suffix, reply) => ({
  method,
  path: new RegExp(`^/exam-prep/sessions/${id}/${suffix}/$`),
  reply,
});

function respond(id) {
  return ({ body: sent }) => {
    const drawn = id === 91 ? CE_DRAWN : CO_DRAWN;
    const at = drawn.findIndex((d) => d.exercise_id === sent?.exercise_id && d.question_index === sent?.question_index);
    return { position: at + 1 };
  };
}

// Start answers an exam start by section; any other start (a practice
// session) gets the practice session Practice 2's frames show.
const start = ({ body: sent }) => {
  if (sent?.kind === "training") return sent.section === "EE" ? trainingBody() : readingTraining;
  if (sent?.section === "EE" && sent.kind) return writingBody();
  if (sent?.kind !== "exam_short") return examSession;
  return sent.section === "CO" ? body(92, 17) : body(91, 11);
};

export const examModeRoutes = [
  { method: "post", path: "/exam-prep/sessions/start/", reply: start },
  forSession(91, "get", "resume", () => body(91, 11)),
  forSession(92, "get", "resume", () => body(92, 17)),
  forSession(93, "get", "resume", () => ({ completed: true, session_id: 93, result: RESULT })),
  forSession(94, "get", "resume", pausedBody),
  forSession(95, "get", "resume", () => writingBody()),
  forSession(95, "post", "draft", ({ body: sent }) => ({ saved_seq: sent.seq, stored: true })),
  forSession(95, "post", "complete", () => WRITING_RESULT),
  forSession(96, "get", "resume", () => ({ completed: true, session_id: 96, result: WRITING_RESULT })),
  forSession(97, "get", "resume", trainingBody),
  forSession(97, "post", "draft", ({ body: sent }) => ({ saved_seq: sent.seq, stored: true })),
  forSession(97, "post", "complete", () => TRAINING_RESULT),
  // The last marked training, linked from the training start.
  forSession(99, "get", "resume", () => ({ completed: true, session_id: 99, result: TRAINING_RESULT })),
  { method: "post", path: "/exam-prep/training/unblock/", reply: () => NUDGE },
  forSession(91, "post", "respond", respond(91)),
  forSession(92, "post", "respond", respond(92)),
  ...[91, 92, 93].map((id) => forSession(id, "post", "complete", () => RESULT)),
];

// What the hub says of the listening test still running, and of an exam mode.
export const EXAM_MODE_UNFINISHED = () => ({
  session_id: 92,
  kind: "exam_short",
  deadline_at: new Date(Date.now() + 17 * 60000).toISOString(),
  timed: true,
  paused: false,
  remaining_seconds: 17 * 60,
});
export const EXAM_MODE_SIZE = {
  CE: { max_questions: 15, seconds_per_question: 90 },
  CO: { max_questions: 15, seconds_per_question: 60 },
  EE: {
    full_seconds: 3600,
    tasks: [
      { task_number: 1, word_min: 60, word_max: 120, seconds: 900 },
      { task_number: 2, word_min: 120, word_max: 150, seconds: 1200 },
      { task_number: 3, word_min: 120, word_max: 180, seconds: 1500 },
    ],
  },
};
