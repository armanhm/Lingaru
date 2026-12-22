// The exam mode frames' fixtures (places/examMode.js): a reading test in
// progress (session 91), a listening test not yet played (92), a finished
// one for the review (93) and a paused reading test (94). The start screen
// reads Practice 2's hub reply. Made up, the fields the API sends. They sit before
// Practice 2's replies, so their ids answer here and every other session id
// still reaches the practice replies.
import examSession from "./examSession.json";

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
  if (sent?.kind !== "exam_short") return examSession;
  return sent.section === "CO" ? body(92, 17) : body(91, 11);
};

export const examModeRoutes = [
  { method: "post", path: "/exam-prep/sessions/start/", reply: start },
  forSession(91, "get", "resume", () => body(91, 11)),
  forSession(92, "get", "resume", () => body(92, 17)),
  forSession(93, "get", "resume", () => ({ completed: true, session_id: 93, result: RESULT })),
  forSession(94, "get", "resume", pausedBody),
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
export const EXAM_MODE_SIZE = { CE: { max_questions: 15, seconds_per_question: 90 }, CO: { max_questions: 15, seconds_per_question: 60 } };
